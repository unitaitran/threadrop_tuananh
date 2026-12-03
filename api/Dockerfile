FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY Threadrop.Api.csproj ./
RUN dotnet restore
COPY . .
RUN dotnet publish -c Release --no-restore -o /out

FROM mcr.microsoft.com/dotnet/aspnet:8.0
WORKDIR /app
COPY --from=build /out ./
RUN mkdir -p wwwroot/uploads && chown -R app:app wwwroot/uploads
USER app
EXPOSE 8080
ENTRYPOINT ["dotnet", "Threadrop.Api.dll"]
