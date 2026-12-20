using System;
using System.Collections.Generic;
using System.Data.Common;
using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.IdentityModel.Tokens;
using WebApi;
using WebApi.Entities;
using WebApi.Helpers;
using Xunit;

namespace Backend.Tests;

public class ChildAccountHttpTests
{
    [Fact]
    public async Task AccountEndpointsBindSerializeAndGuardParentRelationships()
    {
        await using var host = await TestHost.StartAsync();
        var root = await Create(host.Client, "root");
        var nullRoot = await Create(host.Client, "nullroot", null, includeParent: true);
        var child = await Create(host.Client, "child", root, includeParent: true);

        var cancellation = TestContext.Current.CancellationToken;
        using var rootGet = await host.Client.GetAsync($"/accounts/{root}", cancellation);
        Assert.Equal(HttpStatusCode.OK, rootGet.StatusCode);
        using var rootJson = JsonDocument.Parse(await rootGet.Content.ReadAsStringAsync(cancellation));
        Assert.False(rootJson.RootElement.TryGetProperty("parentAccountId", out _));
        using var nullRootGet = await host.Client.GetAsync($"/accounts/{nullRoot}", cancellation);
        Assert.Equal(HttpStatusCode.OK, nullRootGet.StatusCode);
        using var nullRootJson = JsonDocument.Parse(await nullRootGet.Content.ReadAsStringAsync(cancellation));
        Assert.False(nullRootJson.RootElement.TryGetProperty("parentAccountId", out _));
        using var childGet = await host.Client.GetAsync($"/accounts/{child}", cancellation);
        Assert.Equal(HttpStatusCode.OK, childGet.StatusCode);
        using var childJson = JsonDocument.Parse(await childGet.Content.ReadAsStringAsync(cancellation));
        Assert.Equal(root, childJson.RootElement.GetProperty("parentAccountId").GetString());

        using var invalid = await host.Client.PostAsJsonAsync("/accounts", Payload("invalid", "missing", true), cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Contains("Parent account does not exist", await invalid.Content.ReadAsStringAsync(cancellation));

        using var delete = await host.Client.DeleteAsync($"/accounts/{root}", cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, delete.StatusCode);
        using var error = JsonDocument.Parse(await delete.Content.ReadAsStringAsync(cancellation));
        Assert.Equal("Cannot delete an account with child accounts", error.RootElement.GetProperty("message").GetString());

        // Skip the pre-check once to exercise the real database constraint path.
        host.GuardInterceptor.SkipNextGuard = true;
        using var raceDelete = await host.Client.DeleteAsync($"/accounts/{root}", cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, raceDelete.StatusCode);
        using var raceError = JsonDocument.Parse(await raceDelete.Content.ReadAsStringAsync(cancellation));
        Assert.Equal("Cannot delete an account with child accounts", raceError.RootElement.GetProperty("message").GetString());
        Assert.False(host.GuardInterceptor.SkipNextGuard);

        host.SetAdmin(child);
        host.GuardInterceptor.SkipNextGuard = true;
        using var bulkDelete = await host.Client.DeleteAsync("/accounts/delete-all-user-accounts", cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, bulkDelete.StatusCode);
        Assert.Contains("Cannot delete an account with child accounts", await bulkDelete.Content.ReadAsStringAsync(cancellation));
        Assert.False(host.GuardInterceptor.SkipNextGuard);

        using var stillPresent = await host.Client.GetAsync($"/accounts/{child}", cancellation);
        Assert.Equal(HttpStatusCode.OK, stillPresent.StatusCode);
        using var stillPresentJson = JsonDocument.Parse(await stillPresent.Content.ReadAsStringAsync(cancellation));
        Assert.Equal(root, stillPresentJson.RootElement.GetProperty("parentAccountId").GetString());
        using var rootStillPresent = await host.Client.GetAsync($"/accounts/{root}", cancellation);
        Assert.Equal(HttpStatusCode.OK, rootStillPresent.StatusCode);
        using var unrelatedStillPresent = await host.Client.GetAsync($"/accounts/{nullRoot}", cancellation);
        Assert.Equal(HttpStatusCode.OK, unrelatedStillPresent.StatusCode);
    }

    [Fact]
    public async Task SpouseEndpointsBindCreateAndPreserveOrClearPartialUpdates()
    {
        await using var host = await TestHost.StartAsync();
        var spouse = await Create(host.Client, "spouse");
        var createPayload = Payload("account", null, false);
        createPayload["spouseAccountId"] = spouse;
        using var create = await host.Client.PostAsJsonAsync("/accounts", createPayload, TestContext.Current.CancellationToken);
        var createBody = await create.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, create.StatusCode);
        using var createdJson = JsonDocument.Parse(createBody);
        var accountId = createdJson.RootElement.GetProperty("id").GetString()!;
        Assert.Equal(spouse, createdJson.RootElement.GetProperty("spouseAccountId").GetString());

        using var omittedUpdate = await host.Client.PutAsJsonAsync($"/accounts/{accountId}", new { dob = "01-01-2000" }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, omittedUpdate.StatusCode);
        using var omittedJson = JsonDocument.Parse(await omittedUpdate.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal(spouse, omittedJson.RootElement.GetProperty("spouseAccountId").GetString());

        using var clearUpdate = await host.Client.PutAsJsonAsync($"/accounts/{accountId}", new { dob = "01-01-2000", spouseAccountId = (string?)null }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, clearUpdate.StatusCode);
        using var clearedJson = JsonDocument.Parse(await clearUpdate.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.False(clearedJson.RootElement.TryGetProperty("spouseAccountId", out _));

        var invalidPayload = Payload("invalid-spouse", null, false);
        invalidPayload["spouseAccountId"] = "missing";
        using var invalid = await host.Client.PostAsJsonAsync("/accounts", invalidPayload, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Contains("Spouse account does not exist", await invalid.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task SpouseReassignmentAndChildReciprocalAreVisibleOverHttp()
    {
        await using var host = await TestHost.StartAsync();
        var parent = await Create(host.Client, "parent");
        var child = await Create(host.Client, "child", parent, true);
        var root = await Create(host.Client, "root");
        var former = await Create(host.Client, "former");
        var cancellation = TestContext.Current.CancellationToken;

        using var first = await host.Client.PutAsJsonAsync($"/accounts/{root}", new { dob = "01-01-2000", spouseAccountId = former }, cancellation);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        using var assign = await host.Client.PutAsJsonAsync($"/accounts/{child}", new { dob = "01-01-2000", spouseAccountId = root }, cancellation);
        Assert.Equal(HttpStatusCode.OK, assign.StatusCode);
        using var rootGet = await host.Client.GetAsync($"/accounts/{root}", cancellation);
        using var rootJson = JsonDocument.Parse(await rootGet.Content.ReadAsStringAsync(cancellation));
        Assert.Equal(child, rootJson.RootElement.GetProperty("spouseAccountId").GetString());
        using var accountsGet = await host.Client.GetAsync("/accounts", cancellation);
        Assert.Equal(HttpStatusCode.OK, accountsGet.StatusCode);
        using var accountsJson = JsonDocument.Parse(await accountsGet.Content.ReadAsStringAsync(cancellation));
        Assert.Contains(accountsJson.RootElement.EnumerateArray(), account =>
            account.GetProperty("id").GetString() == root && account.GetProperty("spouseAccountId").GetString() == child);
        Assert.Contains(accountsJson.RootElement.EnumerateArray(), account =>
            account.GetProperty("id").GetString() == child && account.GetProperty("spouseAccountId").GetString() == root);
        using var formerGet = await host.Client.GetAsync($"/accounts/{former}", cancellation);
        using var formerJson = JsonDocument.Parse(await formerGet.Content.ReadAsStringAsync(cancellation));
        Assert.False(formerJson.RootElement.TryGetProperty("spouseAccountId", out _));
        using var repeat = await host.Client.PutAsJsonAsync($"/accounts/{root}", new { dob = "01-01-2000", spouseAccountId = child }, cancellation);
        Assert.Equal(HttpStatusCode.OK, repeat.StatusCode);
        using var omitted = await host.Client.PutAsJsonAsync($"/accounts/{root}", new { dob = "01-01-2000" }, cancellation);
        Assert.Equal(HttpStatusCode.OK, omitted.StatusCode);
        using var omittedJson = JsonDocument.Parse(await omitted.Content.ReadAsStringAsync(cancellation));
        Assert.Equal(child, omittedJson.RootElement.GetProperty("spouseAccountId").GetString());
        using var clear = await host.Client.PutAsJsonAsync($"/accounts/{root}", new { dob = "01-01-2000", spouseAccountId = (string?)null }, cancellation);
        Assert.Equal(HttpStatusCode.OK, clear.StatusCode);
        using var childGet = await host.Client.GetAsync($"/accounts/{child}", cancellation);
        using var childJson = JsonDocument.Parse(await childGet.Content.ReadAsStringAsync(cancellation));
        Assert.False(childJson.RootElement.TryGetProperty("spouseAccountId", out _));
    }

    [Fact]
    public async Task NonAdminsCannotSetOrClearSpousesButCanOmitSpouseFields()
    {
        await using var host = await TestHost.StartAsync();
        var spouse = await Create(host.Client, "spouse");
        var createPayload = Payload("account", null, false);
        createPayload["spouseAccountId"] = spouse;
        using var createAsAdmin = await host.Client.PostAsJsonAsync("/accounts", createPayload, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, createAsAdmin.StatusCode);
        using var createdJson = JsonDocument.Parse(await createAsAdmin.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        var accountId = createdJson.RootElement.GetProperty("id").GetString()!;

        host.SetIdentity(accountId);

        using var createWithoutSpouse = await host.Client.PostAsJsonAsync("/accounts", Payload("user-create-without-spouse", null, false), TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, createWithoutSpouse.StatusCode);

        var unauthorizedCreatePayload = Payload("user-create-with-spouse", null, false);
        unauthorizedCreatePayload["spouseAccountId"] = spouse;
        using var rejectedCreate = await host.Client.PostAsJsonAsync("/accounts", unauthorizedCreatePayload, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, rejectedCreate.StatusCode);
        using var createError = JsonDocument.Parse(await rejectedCreate.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal("Unauthorized", createError.RootElement.GetProperty("message").GetString());

        using var omittedUpdate = await host.Client.PutAsJsonAsync($"/accounts/{accountId}", new { dob = "01-01-2000" }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, omittedUpdate.StatusCode);
        using var omittedJson = JsonDocument.Parse(await omittedUpdate.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal(spouse, omittedJson.RootElement.GetProperty("spouseAccountId").GetString());

        using var rejectedAssignment = await host.Client.PutAsJsonAsync($"/accounts/{accountId}", new { dob = "01-01-2000", spouseAccountId = "another-id" }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, rejectedAssignment.StatusCode);
        using var assignmentError = JsonDocument.Parse(await rejectedAssignment.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal("Unauthorized", assignmentError.RootElement.GetProperty("message").GetString());

        using var rejectedClear = await host.Client.PutAsJsonAsync($"/accounts/{accountId}", new { dob = "01-01-2000", spouseAccountId = (string?)null }, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.Unauthorized, rejectedClear.StatusCode);
        using var clearError = JsonDocument.Parse(await rejectedClear.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal("Unauthorized", clearError.RootElement.GetProperty("message").GetString());
        using var unchanged = await host.Client.GetAsync($"/accounts/{accountId}", TestContext.Current.CancellationToken);
        using var unchangedJson = JsonDocument.Parse(await unchanged.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal(spouse, unchangedJson.RootElement.GetProperty("spouseAccountId").GetString());

        host.SetIdentity("test-admin");
        var retryAsAdmin = Payload("user-create-with-spouse", null, false);
        retryAsAdmin["spouseAccountId"] = spouse;
        using var allowedCreate = await host.Client.PostAsJsonAsync("/accounts", retryAsAdmin, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, allowedCreate.StatusCode);


        using var get = await host.Client.GetAsync($"/accounts/{accountId}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
        using var finalJson = JsonDocument.Parse(await get.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.False(finalJson.RootElement.TryGetProperty("spouseAccountId", out _));
    }

    [Fact]
    public async Task SpouseReferencesPreventDeletingTheirTarget()
    {
        await using var host = await TestHost.StartAsync();
        var target = await Create(host.Client, "spouse-target");
        var payload = Payload("spouse-holder", null, false);
        payload["spouseAccountId"] = target;
        using var create = await host.Client.PostAsJsonAsync("/accounts", payload, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, create.StatusCode);

        using var delete = await host.Client.DeleteAsync($"/accounts/{target}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.BadRequest, delete.StatusCode);
        Assert.Contains("Cannot delete an account referenced as a spouse", await delete.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        using var get = await host.Client.GetAsync($"/accounts/{target}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
    }

    [Fact]
    public async Task CreationReportsValidationErrorsAndHidesUnexpectedFailures()
    {
        await using var host = await TestHost.StartAsync();
        await Create(host.Client, "duplicate");
        var cancellation = TestContext.Current.CancellationToken;

        using var duplicate = await host.Client.PostAsJsonAsync("/accounts", Payload("duplicate", null, false), cancellation);
        Assert.Equal(HttpStatusCode.BadRequest, duplicate.StatusCode);
        Assert.Contains("is already registered", await duplicate.Content.ReadAsStringAsync(cancellation));

        host.GuardInterceptor.FailNextCreate = true;
        using var failure = await host.Client.PostAsJsonAsync("/accounts", Payload("other", null, false), cancellation);
        Assert.Equal(HttpStatusCode.InternalServerError, failure.StatusCode);
        var body = await failure.Content.ReadAsStringAsync(cancellation);
        Assert.Contains("Unable to create the account", body);
        Assert.DoesNotContain("sensitive database failure", body);
        Assert.False(host.GuardInterceptor.FailNextCreate);
    }

    [Fact]
    public async Task UnrelatedForeignKeyFailureIsNotReportedAsChildAccountError()
    {
        await using var host = await TestHost.StartAsync();
        var account = await Create(host.Client, "referenced");
        host.AddUnrelatedReference(account);

        using var response = await host.Client.DeleteAsync($"/accounts/{account}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        Assert.DoesNotContain("Cannot delete an account with child accounts", await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        using var get = await host.Client.GetAsync($"/accounts/{account}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
    }

    private static async Task<string> Create(HttpClient client, string name, string? parent = null, bool includeParent = false)
    {
        using var response = await client.PostAsJsonAsync("/accounts", Payload(name, parent, includeParent));
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.OK, body);
        using var json = JsonDocument.Parse(body);
        if (parent == null)
            Assert.False(json.RootElement.TryGetProperty("parentAccountId", out _));
        else
            Assert.Equal(parent, json.RootElement.GetProperty("parentAccountId").GetString());
        return json.RootElement.GetProperty("id").GetString()!;
    }

    private static Dictionary<string, object?> Payload(string name, string? parent, bool includeParent)
    {
        var payload = new Dictionary<string, object?>
        {
            ["title"] = "Mx",
            ["firstName"] = name,
            ["lastName"] = "Example",
            ["role"] = "User",
            ["email"] = name + "@example.test",
            ["dob"] = "01-01-2000",
            ["password"] = "password",
            ["confirmPassword"] = "password"
        };
        if (includeParent)
            payload["parentAccountId"] = parent;
        return payload;
    }

    private sealed class GuardInterceptor : DbCommandInterceptor
    {
        public bool SkipNextGuard { get; set; }
        public bool FailNextCreate { get; set; }

        public override InterceptionResult<DbDataReader> ReaderExecuting(DbCommand command,
            CommandEventData eventData, InterceptionResult<DbDataReader> result)
        {
            if (FailNextCreate && command.CommandText.Contains("SELECT EXISTS", StringComparison.OrdinalIgnoreCase) &&
                command.CommandText.Contains("Email", StringComparison.Ordinal))
            {
                FailNextCreate = false;
                throw new InvalidOperationException("sensitive database failure");
            }
            if (SkipNextGuard && command.CommandText.Contains("SELECT EXISTS", StringComparison.OrdinalIgnoreCase) &&
                command.CommandText.Contains("ParentAccountId", StringComparison.Ordinal))
            {
                SkipNextGuard = false;
                command.CommandText = "SELECT 0";
            }
            return result;
        }
    }

    private sealed class TestHost : IAsyncDisposable
    {
        private const string Secret = "test-jwt-secret-at-least-thirty-two-bytes";
        private readonly IHost _host;
        private readonly SqliteConnection _connection;
        public HttpClient Client { get; }
        public GuardInterceptor GuardInterceptor { get; }

        private TestHost(IHost host, SqliteConnection connection, HttpClient client, GuardInterceptor interceptor)
        {
            _host = host;
            _connection = connection;
            Client = client;
            GuardInterceptor = interceptor;
        }

        public static async Task<TestHost> StartAsync()
        {
            var connectionString = $"Data Source={Guid.NewGuid():N};Mode=Memory;Cache=Shared;Foreign Keys=True";
            var connection = new SqliteConnection(connectionString);
            await connection.OpenAsync();
            var interceptor = new GuardInterceptor();
            var host = new HostBuilder()
                .ConfigureAppConfiguration(config => config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["ConnectionStrings:WebApiDatabase"] = connectionString,
                    ["AppSettings:JwtSecret"] = Secret
                }))
                .ConfigureWebHost(web => web.UseKestrel().UseUrls("http://127.0.0.1:0")
                    .UseSetting(WebHostDefaults.ApplicationKey, typeof(Startup).Assembly.FullName)
                    .UseStartup<Startup>()
                    .ConfigureServices(services => services.AddDbContext<DataContext>(options => options.AddInterceptors(interceptor))))
                .Build();
            try
            {
                await host.StartAsync();
                using (var scope = host.Services.CreateScope())
                {
                    var db = scope.ServiceProvider.GetRequiredService<DataContext>();
                    db.Accounts.Add(new Account { Id = "test-admin", UserName = "test-admin", Role = Role.Admin, Created = DateTime.UtcNow });
                    db.SaveChanges();
                }
                var address = host.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses;
                var client = new HttpClient { BaseAddress = new Uri(System.Linq.Enumerable.Single(address)) };
                var jwt = new JwtSecurityToken(claims: new[] { new Claim("id", "test-admin") },
                    expires: DateTime.UtcNow.AddMinutes(10),
                    signingCredentials: new SigningCredentials(new SymmetricSecurityKey(Encoding.ASCII.GetBytes(Secret)), SecurityAlgorithms.HmacSha256));
                client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", new JwtSecurityTokenHandler().WriteToken(jwt));
                return new TestHost(host, connection, client, interceptor);
            }
            catch
            {
                host.Dispose();
                await connection.DisposeAsync();
                throw;
            }
        }

        public void AddUnrelatedReference(string id)
        {
            using var command = _connection.CreateCommand();
            command.CommandText = "CREATE TABLE OtherReference (AccountId TEXT REFERENCES AspNetUsers(Id)); INSERT INTO OtherReference VALUES ($id)";
            command.Parameters.AddWithValue("$id", id);
            command.ExecuteNonQuery();
        }

        public void SetAdmin(string id)
        {
            using var scope = _host.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<DataContext>();
            var account = db.Accounts.Find(id)!;
            account.Role = Role.Admin;
            db.SaveChanges();
        }

        public void SetIdentity(string id)
        {
            var jwt = new JwtSecurityToken(claims: new[] { new Claim("id", id) },
                expires: DateTime.UtcNow.AddMinutes(10),
                signingCredentials: new SigningCredentials(new SymmetricSecurityKey(Encoding.ASCII.GetBytes(Secret)), SecurityAlgorithms.HmacSha256));
            Client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", new JwtSecurityTokenHandler().WriteToken(jwt));
        }

        public async ValueTask DisposeAsync()
        {
            Client.Dispose();
            await _host.StopAsync();
            _host.Dispose();
            await _connection.DisposeAsync();
        }
    }
}
