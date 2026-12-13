#nullable enable
using Backend.Helpers;
using Backend.Interfaces;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Logging;
using System;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.IO;
using System.Threading.Tasks;
//using Backend.Helpers;
using WebApi.Helpers;

namespace Backend.Services
{
    /// <summary>
    /// Sends HTML email through Brevo's API using the configured sender and API key.
    /// If Brevo IP restrictions are enabled, the application's outbound IP addresses
    /// must be authorized in Brevo; Azure outbound addresses can differ from local ones.
    /// e.g.An Azure App Service can use a different outbound IP for requests it sends than the IP you use to reach it. 
    /// It may also use more than one outbound IP.
    /// Brevo reported 20.120.192.91 as the source of the request made from your Kudu console.Before authorizing it:
	/// In Azure, open App Services → scheduler-api-zp47z4fn → Properties.
    /// 1. Find Outbound IP addresses and Additional/Possible outbound IP addresses.	
    /// 2. Check whether 20.120.192.91 appears in either list.
    /// If it does, add it to Brevo’s authorized IPs and retry.
    /// 
    /// 
    /// This command prints the HTTP status and Brevo’s error message, but not the key:
    /// Add-Type -AssemblyName System.Net.Http; $key = [Environment]::GetEnvironmentVariable('AppSettings:BrevoApiKey'); if (-not $key) { $key = [Environment]::GetEnvironmentVariable('AppSettings__BrevoApiKey') }; if ([string]::IsNullOrWhiteSpace($key)) { 'Key not found in Kudu environment' } else { try { $client = [System.Net.Http.HttpClient]::new(); $client.DefaultRequestHeaders.Add('api-key', $key); $response = $client.GetAsync('https://api.brevo.com/v3/account').GetAwaiter().GetResult(); 'HTTP status: ' + [int]$response.StatusCode; if (-not $response.IsSuccessStatusCode) { $body = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json; 'Brevo message: ' + $body.message }; $client.Dispose() } catch { 'Could not complete the diagnostic request' } }
    /// </summary>
    public class BrevoEmailService : IEmailService
    {
        private readonly ILogger<BrevoEmailService> log;
        private readonly AppSettings _appSettings;
        private readonly HttpClient _httpClient;
        private readonly IConfiguration _configuration;

        public BrevoEmailService(IOptions<AppSettings> appSettings, IHttpClientFactory httpClientFactory, IConfiguration configuration, ILogger<BrevoEmailService> logger)
        {
            log = logger;
            _appSettings = appSettings.Value;
            _httpClient = httpClientFactory.CreateClient();
            _configuration = configuration;
        }

        public Task<bool> SendEmailAsync(string to, string subject, string body)
        {
            return SendEmailCoreAsync(to, subject, body, null);
        }

        private async Task<bool> SendEmailCoreAsync(string to, string subject, string html, string? from)
        {
            try
            {
                var fromEmail = from ?? _appSettings.EmailFrom;

                // Read from configured providers, including user secrets and environment variables.
                var apiKey = _configuration["AppSettings:BrevoApiKey"];

                if (string.IsNullOrWhiteSpace(apiKey) || string.IsNullOrWhiteSpace(fromEmail))
                {
                    log.LogError("Brevo email configuration is incomplete.");
                    throw new HttpStatusException(StatusCodes.Status500InternalServerError, "Email service is not configured.", "EMAIL_CONFIG_MISSING");
                }

                using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.brevo.com/v3/smtp/email");
                request.Headers.Add("api-key", apiKey);

                // Build email JSON
                var emailData = new
                {
                    sender = new { email = fromEmail, name = "TasksAPI" },
                    to = new[] { new { email = to } },
                    subject = subject,
                    htmlContent = html
                };

                request.Content = new StringContent(
                    JsonSerializer.Serialize(emailData),
                    Encoding.UTF8,
                    "application/json"
                );

                // Send the email
                using var response = await _httpClient.SendAsync(request).ConfigureAwait(false);

                if (!response.IsSuccessStatusCode)
                {
                    var providerCode = await GetSafeProviderCodeAsync(response).ConfigureAwait(false);
                    log.LogError("Brevo rejected the email request with status {StatusCode} and code {ProviderCode}.", (int)response.StatusCode, providerCode);
                    throw new HttpStatusException(
                        response.StatusCode == HttpStatusCode.TooManyRequests ? StatusCodes.Status503ServiceUnavailable : StatusCodes.Status502BadGateway,
                        "Email provider is currently unavailable. Please try again later.",
                        "EMAIL_PROVIDER_ERROR");
                }
                log.LogInformation("Email sent via Brevo.");
                return true;
            }
            catch (HttpStatusException)
            {
                throw;
            }
            catch (Exception ex) when (ex is HttpRequestException || ex is TaskCanceledException || ex is IOException)
            {
                log.LogError("Brevo email request failed with {ExceptionType}.", ex.GetType().Name);
                throw new HttpStatusException(StatusCodes.Status502BadGateway, "Email provider is currently unavailable. Please try again later.", "EMAIL_PROVIDER_ERROR");
            }
            catch (Exception ex)
            {
                log.LogError("Brevo email could not be sent due to {ExceptionType}.", ex.GetType().Name);
                throw new HttpStatusException(StatusCodes.Status500InternalServerError, "Email could not be sent.", "EMAIL_SEND_ERROR");
            }
        }

        private static async Task<string> GetSafeProviderCodeAsync(HttpResponseMessage response)
        {
            try
            {
                using var stream = await response.Content.ReadAsStreamAsync().ConfigureAwait(false);
                var buffer = new byte[4097];
                var length = 0;
                while (length < buffer.Length)
                {
                    var read = await stream.ReadAsync(buffer.AsMemory(length, buffer.Length - length)).ConfigureAwait(false);
                    if (read == 0) break;
                    length += read;
                }
                if (length > 4096) return "unknown";
                using var document = JsonDocument.Parse(buffer.AsMemory(0, length));
                if (document.RootElement.ValueKind != JsonValueKind.Object ||
                    !document.RootElement.TryGetProperty("code", out var code) || code.ValueKind != JsonValueKind.String)
                    return "unknown";
                return code.GetString() switch
                {
                    "unauthorized" => "unauthorized",
                    "permission_denied" => "permission_denied",
                    "invalid_parameter" => "invalid_parameter",
                    "missing_parameter" => "missing_parameter",
                    "not_enough_credits" => "not_enough_credits",
                    _ => "unknown"
                };
            }
            catch (Exception ex) when (ex is JsonException || ex is IOException || ex is HttpRequestException || ex is TaskCanceledException)
            {
                return "unknown";
            }
        }
    }
}