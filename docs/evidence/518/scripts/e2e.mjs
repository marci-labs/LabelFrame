// 端到端验证脚本（仓库外临时文件）：用系统 Edge 经反向代理子路径打开 Server 管理界面，
// 审计每个请求的落点、状态灯、下载中心二维码 / 下载按钮、页内切页与刷新。
// 用法：node e2e.mjs <baseUrl> <outDir> <label>   label 含 "gateway" = 经网关子路径；否则 = 直连根路径
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'

const require = createRequire('C:/work/OpenCode/LabelFrame/web/package.json')
const { chromium } = require('playwright-core')

const [, , baseUrl, outDir, label = 'gateway', announcedBase = ''] = process.argv
const viaGateway = label.includes('gateway')
const PREFIX = '/labelframe'
const MSI = 'LabelFrame-Client-0.0.0-e2e.msi'
const MSI_SIZE = 26_214_400

const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
})
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 800 } })
const page = await context.newPage()
page.setDefaultTimeout(8000)

const requests = []
const bad = []
const failed = []
const consoleErrors = []
page.on('request', (r) => requests.push(`${r.method()} ${r.url()}`))
page.on('response', (r) => {
  if (r.status() >= 400) bad.push(`${r.status()} ${r.request().method()} ${r.url()}`)
})
page.on('requestfailed', (r) => failed.push(`${r.method()} ${r.url()} ${r.failure()?.errorText ?? ''}`))
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200))
})

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const urlOf = (line) => {
  try {
    return new URL(line.split(' ')[1])
  } catch {
    return null
  }
}

const pageUrl = viaGateway ? `${baseUrl}${PREFIX}/` : `${baseUrl}/`
const dirPath = viaGateway ? `${PREFIX}/` : `/`

try {
  if (viaGateway) {
    await page.goto(`${baseUrl}${PREFIX}`, { waitUntil: 'load' })
    check('入口 /labelframe（无尾斜杠）跳转到目录形态', new URL(page.url()).pathname === `${PREFIX}/`, page.url())
  }

  await page.goto(pageUrl, { waitUntil: 'load' })
  await page.waitForTimeout(1500)
  const mounted = await page.locator('#root *').count()
  check('页面挂载（#root 有内容）', mounted > 0, `nodes=${mounted}`)
  const title = await page.title()
  check('页面标题为 LabelFrame', title.includes('LabelFrame'), title)

  let connected = false
  try {
    await page.waitForSelector('.status-dot.on', { timeout: 8000 })
    connected = true
  } catch {}
  check('连接状态灯在线', connected)

  await page.getByRole('button', { name: '下载中心' }).click()
  let listed = false
  try {
    await page.waitForSelector(`text=${MSI}`, { timeout: 8000 })
    listed = true
  } catch {}
  check('下载中心列出客户端安装包', listed)

  if (listed) {
    // 服务端通告了对外基地址时，二维码 = 通告值 + 下载路径（不带页面部署前缀）
    const expectQr = announcedBase
      ? `${announcedBase}/api/client-packages/${MSI}`
      : `${baseUrl}${dirPath}api/client-packages/${MSI}`
    const qr = await page.locator(`img[title$="/api/client-packages/${MSI}"]`).first().getAttribute('title').catch(() => null)
    check(
      announcedBase ? '下载二维码 = 通告基地址 + 下载路径' : '下载二维码 = origin + 部署前缀 + 下载路径',
      qr === expectQr,
      qr ?? 'not found',
    )

    const expectHref = `${dirPath}api/client-packages/${MSI}`
    const href = await page.locator(`a[title="下载 ${MSI}"]`).first().getAttribute('href').catch(() => null)
    check('「下载」按钮 href', href === expectHref, href ?? 'not found')

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.locator(`a[title="下载 ${MSI}"]`).first().click(),
    ])
    const saved = path.join(outDir, `${label}-${download.suggestedFilename()}`)
    await download.saveAs(saved)
    const size = fs.statSync(saved).size
    check('点「下载」得到完整文件', size === MSI_SIZE, `suggested=${download.suggestedFilename()} size=${size}`)

    await page.goto(pageUrl, { waitUntil: 'load' })
    await page.waitForTimeout(1000)
    await page.getByRole('button', { name: '下载中心' }).click()
    await page.waitForTimeout(800)
  }
  await page.screenshot({ path: path.join(outDir, `${label}-download-center.png`) })

  await page.getByRole('button', { name: '在线设备' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: '下载中心' }).click()
  await page.waitForTimeout(500)
  check('页内切页后 pathname 不变', new URL(page.url()).pathname === dirPath, page.url())

  await page.reload({ waitUntil: 'load' })
  await page.waitForTimeout(1500)
  check('刷新后页面可用', (await page.locator('#root *').count()) > 0)
} catch (e) {
  check('脚本执行无异常', false, String(e).slice(0, 300))
}

// 排除对「无尾斜杠入口」本身的导航请求（它按设计由网关 301 到目录形态）
const leaks = viaGateway
  ? requests.filter((line) => {
      const u = urlOf(line)
      return u && u.origin === baseUrl && u.pathname !== PREFIX && !u.pathname.startsWith(`${PREFIX}/`)
    })
  : []
check('没有请求漏到站点根（/labelframe/ 之外）', leaks.length === 0, leaks.slice(0, 6).join(' | '))
const appBad = bad.filter((line) => {
  const u = urlOf(line)
  return viaGateway ? u && u.pathname.startsWith(`${PREFIX}/`) : true
})
check('应用请求无 4xx / 5xx', appBad.length === 0, appBad.slice(0, 6).join(' | '))
// 下载导航在 Chromium 里以 net::ERR_ABORTED 收尾（请求转为下载），不算失败
const realFailed = failed.filter((line) => !(line.includes('net::ERR_ABORTED') && /\/api\/(client|pda|plugin)-packages\//.test(line)))
check('无网络层失败请求', realFailed.length === 0, realFailed.slice(0, 6).join(' | '))
check('无控制台错误', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))

fs.writeFileSync(path.join(outDir, `${label}-requests.txt`), requests.join('\n') + '\n')
fs.writeFileSync(path.join(outDir, `${label}-results.json`), JSON.stringify(results, null, 2))
await browser.close()
const failedCount = results.filter((r) => !r.ok).length
console.log(`SUMMARY ${label}: ${results.length - failedCount}/${results.length} passed`)
process.exit(failedCount ? 1 : 0)
