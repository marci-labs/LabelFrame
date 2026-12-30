// 根路径静态托管冒烟（仓库外临时文件）：客户端构建产物 web/dist 以站点根静态托管时资源应全部加载。
// 用法：node root-static.mjs <baseUrl> <outDir>
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'

const require = createRequire('C:/work/OpenCode/LabelFrame/web/package.json')
const { chromium } = require('playwright-core')

const [, , baseUrl, outDir] = process.argv
const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
})
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
page.setDefaultTimeout(8000)

const requests = []
const bad = []
const failed = []
page.on('request', (r) => requests.push(`${r.method()} ${r.url()}`))
page.on('response', (r) => {
  if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`)
})
page.on('requestfailed', (r) => failed.push(`${r.method()} ${r.url()} ${r.failure()?.errorText ?? ''}`))

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

await page.goto(`${baseUrl}/`, { waitUntil: 'load' })
await page.waitForTimeout(1500)
const mounted = await page.locator('#root *').count()
check('页面挂载（#root 有内容）', mounted > 0, `nodes=${mounted}`)
await page.screenshot({ path: path.join(outDir, 'root-client-workbench.png') })

const assetRequests = requests.filter((line) => /\/assets\//.test(line))
// 页面只发出 JS 与 CSS 两个资源请求；favicon 由浏览器自行获取，不经页面请求事件上报（另用 curl 验证）
check('资源请求（JS / CSS）已发出', assetRequests.length >= 2, `${assetRequests.length} 个`)
const isAsset = (line) => /\/assets\/|favicon|apple-touch-icon/.test(line)
check('资源无 4xx / 5xx', bad.filter(isAsset).length === 0, bad.filter(isAsset).join(' | '))
check('资源无网络层失败', failed.filter(isAsset).length === 0, failed.filter(isAsset).join(' | '))
// 静态托管没有后端，API 404 属预期，单独记录不计失败
const apiBad = bad.filter((line) => line.includes('/api/') || line.includes('/healthz'))
console.log(`INFO 静态托管下 API 不可达（预期）：${apiBad.length} 条，如 ${apiBad.slice(0, 2).join(' | ')}`)

fs.writeFileSync(path.join(outDir, 'root-client-requests.txt'), requests.join('\n') + '\n')
fs.writeFileSync(path.join(outDir, 'root-client-results.json'), JSON.stringify(results, null, 2))
await browser.close()
const failedCount = results.filter((r) => !r.ok).length
console.log(`SUMMARY root-client: ${results.length - failedCount}/${results.length} passed`)
process.exit(failedCount ? 1 : 0)
