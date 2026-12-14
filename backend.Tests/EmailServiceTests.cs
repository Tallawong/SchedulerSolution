using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Backend.Helpers;
using Backend.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using WebApi.Helpers;
using WebApi.Middleware;
using Xunit;

namespace Backend.Tests;

public class EmailServiceTests
{
    [Fact]
    public async Task SuccessfulResponseReturnsTrue()
    {
        var service = CreateService(HttpStatusCode.Created);

        Assert.True(await service.SendEmailAsync("person@example.com", "Subject", "Body"));
    }

    [Theory]
    [InlineData(HttpStatusCode.BadRequest, StatusCodes.Status502BadGateway)]
    [InlineData(HttpStatusCode.Unauthorized, StatusCodes.Status502BadGateway)]
    [InlineData(HttpStatusCode.InternalServerError, StatusCodes.Status502BadGateway)]
    [InlineData(HttpStatusCode.TooManyRequests, StatusCodes.Status503ServiceUnavailable)]
    public async Task RejectedResponseRaisesSanitizedProviderError(HttpStatusCode providerStatus, int expectedStatus)
    {
        var service = CreateService(providerStatus);

        var error = await Assert.ThrowsAsync<HttpStatusException>(() => service.SendEmailAsync("person@example.com", "Subject", "Body"));

        Assert.Equal(expectedStatus, error.StatusCode);
        Assert.Equal("EMAIL_PROVIDER_ERROR", error.ErrorCode);
        Assert.DoesNotContain("private provider details", error.ToString());
        Assert.DoesNotContain("test-api-key", error.ToString());
    }

    [Fact]
    public async Task MiddlewareReturnsStructuredProviderError()
    {
        var service = CreateService(HttpStatusCode.TooManyRequests);
        var middleware = new ErrorHandlerMiddleware(async _ => await service.SendEmailAsync("person@example.com", "Subject", "Body"));
        var context = new DefaultHttpContext();
        context.Response.Body = new MemoryStream();

        await middleware.Invoke(context);

        Assert.Equal(StatusCodes.Status503ServiceUnavailable, context.Response.StatusCode);
        context.Response.Body.Position = 0;
        using var json = await JsonDocument.ParseAsync(context.Response.Body, cancellationToken: TestContext.Current.CancellationToken);
        Assert.Equal("EMAIL_PROVIDER_ERROR", json.RootElement.GetProperty("errorCode").GetString());
        Assert.DoesNotContain("private provider details", json.RootElement.ToString());
    }

    private static BrevoEmailService CreateService(HttpStatusCode status)
    {
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["AppSettings:BrevoApiKey"] = "test-api-key"
        }).Build();
        return new BrevoEmailService(
            Options.Create(new AppSettings { EmailFrom = "sender@example.com" }),
            new TestHttpClientFactory(status), configuration, NullLogger<BrevoEmailService>.Instance);
    }

    private sealed class TestHttpClientFactory(HttpStatusCode status) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(new TestHandler(status));
    }

    private sealed class TestHandler(HttpStatusCode status) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            return Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent("private provider details") });
        }
    }
}
