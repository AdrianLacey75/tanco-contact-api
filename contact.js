// TODO: Ensure the following are set in Azure Function App → Settings → Environment variables:
// DATAVERSE_URL, DATAVERSE_CLIENT_ID, DATAVERSE_CLIENT_SECRET, DATAVERSE_TENANT_ID
// For local development, copy local.settings.json.example to local.settings.json and fill in values.

import { app } from '@azure/functions'
import { ConfidentialClientApplication } from '@azure/msal-node'

const ALLOWED_ORIGINS = [
  'https://tanco.global',
  'https://ambitious-glacier-036434e03.6.azurestaticapps.net',
  'http://localhost:3000',
]

const VALID_SUBJECTS = [
  'Request a Quote',
  'Request a Demo',
  'Parts & Service',
  'General Enquiry',
]

const getCorsHeaders = (requestOrigin) => {
  const origin = ALLOWED_ORIGINS.includes(requestOrigin) ? requestOrigin : ALLOWED_ORIGINS[0]
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  }
}

const getMsalToken = async () => {
  const msalClient = new ConfidentialClientApplication({
    auth: {
      clientId: process.env.DATAVERSE_CLIENT_ID,
      authority: `https://login.microsoftonline.com/${process.env.DATAVERSE_TENANT_ID}`,
      clientSecret: process.env.DATAVERSE_CLIENT_SECRET,
    },
  })
  const result = await msalClient.acquireTokenByClientCredential({
    scopes: ['https://tanco.crm4.dynamics.com/.default'],
  })
  return result.accessToken
}

const dataverseRequest = async (method, path, token, body) => {
  const response = await fetch(`${process.env.DATAVERSE_URL}/api/data/v9.2/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'OData-MaxVersion': '4.0',
      'OData-Version': '4.0',
      Accept: 'application/json',
      Prefer: 'return=representation',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  return response
}

const getOrCreateContact = async (token, email, firstName, lastName, phone) => {
  // Look up existing contact by email
  const lookup = await dataverseRequest(
    'GET',
    `contacts?$filter=emailaddress1 eq '${encodeURIComponent(email)}'&$select=contactid&$top=1`,
    token
  )
  const lookupData = await lookup.json()
  if (lookupData.value && lookupData.value.length > 0) {
    return lookupData.value[0].contactid
  }
  // Create new contact
  const create = await dataverseRequest('POST', 'contacts', token, {
    firstname: firstName,
    lastname: lastName,
    emailaddress1: email,
    telephone1: phone || '',
  })
  const entityId = create.headers.get('OData-EntityId') || ''
  // Extract GUID from URL like .../contacts(guid)
  const match = entityId.match(/\(([^)]+)\)$/)
  if (!match) throw new Error('Could not extract contactid from OData-EntityId header')
  return match[1]
}

const createLead = async (token, { firstName, lastName, email, phone, subject, message }) => {
  const response = await dataverseRequest('POST', 'leads', token, {
    firstname: firstName,
    lastname: lastName,
    emailaddress1: email,
    telephone1: phone || '',
    subject: subject,
    description: message,
    leadsourcecode: 8,
  })
  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Dataverse Lead creation failed: ${error}`)
  }
}

const createCase = async (token, { firstName, lastName, email, phone, subject, message }) => {
  const contactId = await getOrCreateContact(token, email, firstName, lastName, phone)
  const response = await dataverseRequest('POST', 'incidents', token, {
    title: `${subject} — ${firstName} ${lastName}`.trim(),
    description: message,
    'customerid_contact@odata.bind': `/contacts(${contactId})`,
    caseorigincode: 3,
  })
  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Dataverse Case creation failed: ${error}`)
  }
}

async function contactHandler(request, context) {
  const requestOrigin = request.headers.get('origin') || ''
  const corsHeaders = getCorsHeaders(requestOrigin)

  // Handle OPTIONS preflight
  if (request.method === 'OPTIONS') {
    return { status: 204, headers: corsHeaders }
  }

  // Parse and validate body
  let body
  try {
    body = await request.json()
  } catch {
    return {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
      body: JSON.stringify({ error: 'Invalid JSON body' }),
    }
  }

  const { fullName, email, subject, message, phone } = body

  if (!fullName || !email || !subject || !message) {
    return {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
      body: JSON.stringify({ error: 'Missing required fields' }),
    }
  }

  if (!VALID_SUBJECTS.includes(subject)) {
    return {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
      body: JSON.stringify({ error: 'Invalid subject value' }),
    }
  }

  // Split fullName into first/last
  const spaceIndex = fullName.trim().indexOf(' ')
  const firstName = spaceIndex > -1 ? fullName.trim().slice(0, spaceIndex) : ''
  const lastName = spaceIndex > -1 ? fullName.trim().slice(spaceIndex + 1) : fullName.trim()

  try {
    const token = await getMsalToken()
    const payload = { firstName, lastName, email, phone, subject, message }

    if (subject === 'Parts & Service') {
      await createCase(token, payload)
    } else {
      await createLead(token, payload)
    }

    return {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
      body: JSON.stringify({ success: true }),
    }
  } catch (error) {
    context.error('Dataverse submission error:', error)
    return {
      status: 500,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
      body: JSON.stringify({ error: 'Submission failed. Please try again.' }),
    }
  }
}

app.http('contact', {
  methods: ['GET', 'POST', 'OPTIONS'],
  authLevel: 'anonymous',
  handler: contactHandler,
})
