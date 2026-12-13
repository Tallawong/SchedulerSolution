using System;
using System.Collections.Generic;
using System.IdentityModel.Tokens.Jwt;
using System.Reflection;
using System.Text;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using WebApi.Entities;
using WebApi.Helpers;
using WebApi.Services;
using Xunit;

namespace Backend.Tests;

public class JwtSecretTests
{
    [Fact]
    public void JwtSecretConfigurationSignsAValidToken()
    {
        const string secret = "test-jwt-signing-secret-at-least-32-bytes";
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["AppSettings:JwtSecret"] = secret
        }).Build();
        var settings = configuration.GetSection("AppSettings").Get<AppSettings>()!;
        var service = CreateService(settings);
        var account = new Account { Id = "test-account", FirstName = "Test", LastName = "User" };

        var token = (string)GenerateToken().Invoke(service, new object[] { account, false })!;
        var principal = new JwtSecurityTokenHandler().ValidateToken(token, new TokenValidationParameters
        {
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.ASCII.GetBytes(settings.JwtSecret)),
            ValidateIssuer = false,
            ValidateAudience = false,
            ClockSkew = TimeSpan.Zero
        }, out _);

        Assert.Equal(secret, settings.JwtSecret);
        Assert.Equal(account.Id, principal.FindFirst("id")?.Value);
    }

    [Fact]
    public void MissingJwtSecretProducesConfigurationDiagnostic()
    {
        var service = CreateService(new AppSettings());
        var exception = Assert.Throws<TargetInvocationException>(() =>
            GenerateToken().Invoke(service, new object[] { new Account(), false }));

        Assert.IsType<InvalidOperationException>(exception.InnerException);
        Assert.Contains("AppSettings:JwtSecret", exception.InnerException!.Message);
    }

    private static MethodInfo GenerateToken() =>
        typeof(AccountService).GetMethod("generateJwtToken", BindingFlags.Instance | BindingFlags.NonPublic)!;

    private static AccountService CreateService(AppSettings settings) =>
        new(null!, null!, Options.Create(settings), null!, null!, null!, null!, null!, null!, null!, NullLogger<AccountService>.Instance);
}
