using System;
using System.Collections.Generic;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Backend.Helpers;
using Backend.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using WebApi.Helpers;
using Xunit;

namespace Backend.Tests;

public class BrevoEmailDiagnosticsTests
{
    [Fact]
    public async Task SendsConfiguredKeyAndSenderToBrevo()
    {
        var handler = new DelegateHandler(async request =>
        {
            Assert.Equal(HttpMethod.Post, request.Method);
            Assert.Equal("https://api.brevo.com/v3/smtp/email", request.RequestUri!.ToString());
            Assert.Equal("test-api-key", Assert.Single(request.Headers.GetValues("api-key")));
            using var json = JsonDocument.Parse(await request.Content!.ReadAsStringAsync());
            Assert.Equal("sender@example.com", json.RootElement.GetProperty("sender").GetProperty("email").GetString());
            Assert.Equal("person@example.com", json.RootElement.GetProperty("to")[0].GetProperty("email").GetString());
            return new HttpResponseMessage(HttpStatusCode.Created);
        });
        var prefix = "BREVO_TEST_" + Guid.NewGuid().ToString("N") + "_";
        var name = prefix + "AppSettings__BrevoApiKey";
        Environment.SetEnvironmentVariable(name, "test-api-key");
        try
        {
            var config = new ConfigurationBuilder().AddEnvironmentVariables(prefix).Build();
            Assert.True(await CreateService(config, handler).SendEmailAsync("person@example.com", "Subject", "Body"));
        }
        finally
        {
            Environment.SetEnvironmentVariable(name, null);
        }
    }

    [Theory]
    [InlineData(null, "sender@example.com")]
    [InlineData("  ", "sender@example.com")]
    [InlineData("test-api-key", "")]
    public async Task MissingConfigurationRaisesSafeError(string? key, string sender)
    {
        var handler = new DelegateHandler(_ => throw new InvalidOperationException("Request should not be sent"));
        var error = await Assert.ThrowsAsync<HttpStatusException>(() => CreateService(Configuration(key), handler, sender: sender).SendEmailAsync("person@example.com", "Subject", "Body"));
        Assert.Equal(StatusCodes.Status500InternalServerError, error.StatusCode);
        Assert.Equal("EMAIL_CONFIG_MISSING", error.ErrorCode);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task TransportFailureRaisesSafeError(bool timeout)
    {
        var handler = new DelegateHandler(_ => throw (timeout ? new TaskCanceledException("private details") : new HttpRequestException("private details")));
        var error = await Assert.ThrowsAsync<HttpStatusException>(() => CreateService(Configuration("test-api-key"), handler).SendEmailAsync("person@example.com", "Subject", "Body"));
        Assert.Equal(StatusCodes.Status502BadGateway, error.StatusCode);
        Assert.Equal("EMAIL_PROVIDER_ERROR", error.ErrorCode);
        Assert.DoesNotContain("private details", error.ToString());
    }

    [Theory]
    [InlineData("{\"code\":\"unauthorized\",\"message\":\"private details\"}", "unauthorized")]
    [InlineData("{\"code\":\"test-api-key\",\"message\":\"private details\"}", "unknown")]
    [InlineData("invalid response with private details", "unknown")]
    public async Task ProviderDiagnosticsAreAllowlisted(string body, string expectedCode)
    {
        var logger = new RecordingLogger();
        var handler = new DelegateHandler(_ => Task.FromResult(new HttpResponseMessage(HttpStatusCode.Unauthorized) { Content = new StringContent(body) }));
        var error = await Assert.ThrowsAsync<HttpStatusException>(() => CreateService(Configuration("test-api-key"), handler, logger).SendEmailAsync("person@example.com", "Subject", "Body"));
        Assert.Equal(StatusCodes.Status502BadGateway, error.StatusCode);
        Assert.Contains(logger.Messages, message => message.Contains("401") && message.Contains(expectedCode));
        Assert.DoesNotContain(logger.Messages, message => message.Contains("private details") || message.Contains("test-api-key") || message.Contains("person@example.com"));
        Assert.DoesNotContain("private details", error.ToString());
    }

    private static IConfiguration Configuration(string? key) => new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["AppSettings:BrevoApiKey"] = key }).Build();

    private static BrevoEmailService CreateService(IConfiguration config, HttpMessageHandler handler, ILogger<BrevoEmailService>? logger = null, string sender = "sender@example.com") =>
        new(Options.Create(new AppSettings { EmailFrom = sender }), new TestFactory(handler), config, logger ?? new RecordingLogger());

    private sealed class TestFactory(HttpMessageHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
    }

    private sealed class DelegateHandler(Func<HttpRequestMessage, Task<HttpResponseMessage>> send) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => send(request);
    }

    private sealed class RecordingLogger : ILogger<BrevoEmailService>
    {
        public List<string> Messages { get; } = [];
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) => Messages.Add(formatter(state, exception));
    }
}
