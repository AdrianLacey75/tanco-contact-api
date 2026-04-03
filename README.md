# Tanco Contact API

Azure Function HTTP proxy between the Tanco contact form and Microsoft Dataverse.

## Routing

| Subject | Dataverse Entity |
|---|---|
| Request a Quote | Lead |
| Request a Demo | Lead |
| General Enquiry | Lead |
| Parts & Service | Case (with Contact lookup/creation) |

All Leads are created with `leadsourcecode: 8` (Web). Cases are created with `caseorigincode: 3` (Web) and bound to a Contact record (looked up by email, or created if not found).

## Local Development

1. Install dependencies:
   ```
   npm install
   ```
2. Copy `local.settings.json.example` to `local.settings.json` and fill in your Dataverse credentials.
3. Start the function locally:
   ```
   npm start
   ```
   Requires [Azure Functions Core Tools](https://learn.microsoft.com/en-us/azure/azure-functions/functions-run-local) installed globally.

## Required Azure Application Settings

Set these in the Function App under Settings > Environment variables:

- `DATAVERSE_URL` — Dataverse environment URL (e.g. `https://org.crm.dynamics.com`)
- `DATAVERSE_CLIENT_ID` — App registration client ID
- `DATAVERSE_CLIENT_SECRET` — App registration client secret
- `DATAVERSE_TENANT_ID` — Azure AD tenant ID

## Deployment

Push to `main` triggers GitHub Actions, which deploys to `func-tanco-contact-api` via publish profile.

The repository secret `AZURE_FUNCTION_PUBLISH_PROFILE` must contain the publish profile downloaded from the Azure portal.

## Website Integration

In the `tanco-conversion-site` repo, set the contact API URL:

- `.env.local` for local dev:
  ```
  NEXT_PUBLIC_CONTACT_API_URL=https://func-tanco-contact-api-ayfgfmcta8e6a8gg.westeurope-01.azurewebsites.net/api/contact
  ```
- Add the same value as a GitHub Actions secret/variable for production builds.
