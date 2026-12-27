# Distribution & Directory Listing Checklist — Step 20

## 1. Public listing vs custom connector
- **Custom connector:** Best for one paying enterprise client (private `/mcp` URL).
- **Public directory listing (Claude Connectors Directory / ChatGPT Plugin Directory):** Best for self-serve SaaS customers.

## 2. Claude Connectors Directory checklist
- [ ] Live HTTPS Streamable HTTP `/mcp` URL with OAuth 2.1 + PKCE
- [ ] Privacy policy URL & Terms of Service URL
- [ ] Screenshots showing real flows in Claude
- [ ] Clear tool descriptions, read-only / destructive annotations
- [ ] Dedicated reviewer test account with sample data (no production secrets)

## 3. ChatGPT Plugin Directory checklist
- [ ] Compatible custom MCP server tested in ChatGPT Plugins
- [ ] **No checkout or payment form inside chat/widgets** — upgrades happen on Stripe's hosted Checkout page outside the chat
- [ ] Verified cross-client responses (`content[0].text` + `structuredContent`)

## 4. Pricing model note
- **Rails (per company/month):** Free (\$0, 100 calls), Pro (\$29, 2,000 calls), Team (\$99, 10,000 calls).
- **Outcome-based pricing idea:** Charge per accepted business result (e.g., per reconciled annual report or bulk-imported batch) for enterprise clients.

