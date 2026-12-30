using System.Net;
using LabelFrame.Server;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace LabelFrame.Server.Tests;

/// <summary>
/// 三类包下载端点的 HTTP 集成测试：HEAD 与 GET 同响应头且无响应体（下载器以 HEAD 探测大小 / 存在性）；
/// HEAD 不存在的文件为 404；GET 行为不变。
/// </summary>
public sealed class PackageDownloadHeadTests : IDisposable
{
    private static readonly byte[] Payload = [0x4d, 0x5a, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06];

    private readonly string _directory;
    private readonly WebApplicationFactory<Program> _factory;
    private readonly HttpClient _client;

    public PackageDownloadHeadTests()
    {
        _directory = Path.Combine(Path.GetTempPath(), $"lfpkghead-it-{Guid.NewGuid():N}");
        Directory.CreateDirectory(_directory);
        Environment.SetEnvironmentVariable("LABELFRAME_SERVER_DB", Path.Combine(_directory, "server.db"));
        Environment.SetEnvironmentVariable("LABELFRAME_SERVER_TEMPLATES_DB", Path.Combine(_directory, "templates.db"));
        Environment.SetEnvironmentVariable("LABELFRAME_SERVER_LOGS_DB", Path.Combine(_directory, "logs.db"));
        Environment.SetEnvironmentVariable("LABELFRAME_SERVER_CLIENT_PACKAGES", Path.Combine(_directory, "client-packages"));
        Environment.SetEnvironmentVariable("LABELFRAME_SERVER_PDA_PACKAGES", Path.Combine(_directory, "pda-packages"));
        Environment.SetEnvironmentVariable("LABELFRAME_SERVER_PLUGIN_PACKAGES", Path.Combine(_directory, "plugin-packages"));
        _factory = new WebApplicationFactory<Program>();
        _client = _factory.CreateClient();
    }

    public static TheoryData<string, string, string> DownloadEndpoints => new()
    {
        { "client-packages", "sample-1.0.0.msi", "application/octet-stream" },
        { "pda-packages", "sample-1.0.0.apk", "application/vnd.android.package-archive" },
        { "plugin-packages", "sample-1.0.0.lfplugin", "application/octet-stream" },
    };

    [Theory]
    [MemberData(nameof(DownloadEndpoints))]
    public async Task Head_existing_file_should_mirror_get_headers_without_body(string kind, string fileName, string contentType)
    {
        await DropFileAsync(kind, fileName);
        var url = $"/api/{kind}/{fileName}";

        using var head = await _client.SendAsync(new HttpRequestMessage(HttpMethod.Head, url));
        Assert.Equal(HttpStatusCode.OK, head.StatusCode);
        Assert.Equal(contentType, head.Content.Headers.ContentType?.MediaType);
        Assert.Equal(Payload.Length, head.Content.Headers.ContentLength);
        Assert.Contains(fileName, head.Content.Headers.ContentDisposition?.ToString());
        Assert.Empty(await head.Content.ReadAsByteArrayAsync());

        using var get = await _client.GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
        Assert.Equal(contentType, get.Content.Headers.ContentType?.MediaType);
        Assert.Equal(head.Content.Headers.ContentDisposition?.ToString(), get.Content.Headers.ContentDisposition?.ToString());
        Assert.Equal(Payload, await get.Content.ReadAsByteArrayAsync());
    }

    [Theory]
    [MemberData(nameof(DownloadEndpoints))]
    public async Task Head_missing_file_should_be_404(string kind, string fileName, string _)
    {
        using var head = await _client.SendAsync(new HttpRequestMessage(HttpMethod.Head, $"/api/{kind}/no-such{Path.GetExtension(fileName)}"));
        Assert.Equal(HttpStatusCode.NotFound, head.StatusCode);
    }

    private async Task DropFileAsync(string kind, string fileName)
    {
        var dir = Path.Combine(_directory, kind);
        Directory.CreateDirectory(dir);
        await File.WriteAllBytesAsync(Path.Combine(dir, fileName), Payload);
    }

    public void Dispose()
    {
        GC.SuppressFinalize(this);
        _client.Dispose();
        _factory.Dispose();
        foreach (var name in new[]
                 {
                     "LABELFRAME_SERVER_DB", "LABELFRAME_SERVER_TEMPLATES_DB", "LABELFRAME_SERVER_LOGS_DB",
                     "LABELFRAME_SERVER_CLIENT_PACKAGES", "LABELFRAME_SERVER_PDA_PACKAGES", "LABELFRAME_SERVER_PLUGIN_PACKAGES",
                 })
        {
            Environment.SetEnvironmentVariable(name, null);
        }
        try
        {
            Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
            if (Directory.Exists(_directory))
            {
                Directory.Delete(_directory, true);
            }
        }
        catch (IOException)
        {
            // WAL 文件句柄延迟释放时忽略临时目录清理失败
        }
    }
}
