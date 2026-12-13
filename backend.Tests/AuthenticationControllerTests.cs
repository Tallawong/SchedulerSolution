using System;
using System.Net;
using System.Reflection;
using Backend.Interfaces;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using WebApi.Controllers;
using WebApi.Helpers;
using WebApi.Models.Accounts;
using Xunit;

namespace Backend.Tests;

public class AuthenticationControllerTests
{
    private static readonly AuthenticateRequest Request = new()
    {
        Email = "user@example.test",
        Password = "password",
        Dob = "01-01-2000"
    };

    [Fact]
    public void InvalidCredentialsReturnExpectedMessage()
    {
        var controller = CreateController(new AppException("Email, DOB or password is incorrect"));

        var result = Assert.IsType<BadRequestObjectResult>(controller.Authenticate(Request).Result);

        Assert.Equal("Email, DOB or password is incorrect", result.Value);
    }

    [Fact]
    public void UnexpectedErrorsReturnSafeServerError()
    {
        var controller = CreateController(new ArgumentNullException("s"));

        var result = Assert.IsType<ObjectResult>(controller.Authenticate(Request).Result);

        Assert.Equal(StatusCodes.Status500InternalServerError, result.StatusCode);
        Assert.DoesNotContain("Value cannot be null", result.Value!.ToString());
        Assert.Contains("Unable to sign in", result.Value.ToString());
    }

    [Fact]
    public void SuccessfulAuthenticationReturnsResponseAndSetsRefreshCookie()
    {
        var controller = CreateController(null);

        var result = Assert.IsType<OkObjectResult>(controller.Authenticate(Request).Result);

        Assert.IsType<AuthenticateResponse>(result.Value);
        Assert.Contains("refreshToken=", controller.Response.Headers.SetCookie.ToString());
    }

    private static AccountsController CreateController(Exception? exception)
    {
        var service = DispatchProxy.Create<IAccountService, AccountServiceProxy>();
        ((AccountServiceProxy)service).Exception = exception;
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Loopback;
        return new AccountsController(service, null!, Options.Create(new AppSettings()), null!, NullLogger<AccountsController>.Instance)
        {
            ControllerContext = new ControllerContext { HttpContext = context }
        };
    }
}

public class AccountServiceProxy : DispatchProxy
{
    public Exception? Exception { get; set; }

    protected override object? Invoke(MethodInfo? targetMethod, object?[]? args)
    {
        if (targetMethod?.Name != nameof(IAccountService.Authenticate))
            throw new NotSupportedException();
        if (Exception != null)
            throw Exception;
        return new AuthenticateResponse { RefreshToken = "test-refresh-token" };
    }
}
