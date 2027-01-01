# Use OpenAPI Generator (1 & 2 are prerequisites)

# 1) Get the OpenAPI JSON  file from your running C# application (usually found at /openapi/v1.json). 
# Save it as v1.json in your project folder.

# 2) Install OpenAPI Generator:
# You can install OpenAPI Generator via several methods, we have chosen this one:
# npm install @openapitools/openapi-generator-cli -g

# 3) Generate the Angular access code using OpenAPI Generator:
#$env:JAVA_TOOL_OPTIONS="-Dio.swagger.parser.v3.util.RemoteUrl.trustAll=true"
npx @openapitools/openapi-generator-cli generate -i ./v1.json -g typescript-angular -o ../../frontend/src/app/shared/openapi-api-client