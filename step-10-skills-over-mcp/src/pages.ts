export function renderLoginPage(search: string): Response {
	const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Sign in — Stockroom MCP</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 400px; margin: 4rem auto; padding: 0 1rem; color: #111; }
    h1 { font-size: 1.4rem; margin-bottom: 0.5rem; }
    p.sub { color: #555; font-size: 0.9rem; margin-bottom: 1.5rem; }
    label { display: block; font-size: 0.85rem; margin-top: 0.9rem; font-weight: 600; }
    input { width: 100%; box-sizing: border-box; padding: 0.55rem; margin-top: 0.25rem; border: 1px solid #ccc; border-radius: 6px; }
    button { margin-top: 1.2rem; width: 100%; padding: 0.65rem; border: 0; border-radius: 6px; background: #111; color: #fff; font-weight: 600; cursor: pointer; }
    button.secondary { background: #eee; color: #111; margin-top: 0.6rem; }
    #msg { margin-top: 1rem; color: #b91c1c; font-size: 0.9rem; }
  </style>
</head>
<body>
  <h1>Sign in to Stockroom</h1>
  <p class="sub">Connect your account to use Stockroom MCP tools.</p>
  <form id="authForm">
    <label>Name (for new accounts)<input id="name" type="text" placeholder="Ali Khan" /></label>
    <label>Email<input id="email" type="email" required placeholder="you@company.com" /></label>
    <label>Password<input id="password" type="password" required minlength="8" /></label>
    <button type="submit">Sign in</button>
    <button type="button" id="signupBtn" class="secondary">Create new account</button>
  </form>
  <div id="msg"></div>
  <script>
    const search = ${JSON.stringify(search)};
    const msg = document.getElementById("msg");
    async function submit(mode) {
      msg.textContent = "";
      const email = document.getElementById("email").value;
      const password = document.getElementById("password").value;
      const name = document.getElementById("name").value || email.split("@")[0];
      const endpoint = mode === "signup" ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email";
      const body = mode === "signup" ? { name, email, password } : { email, password };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        msg.textContent = err.message || "Authentication failed (" + res.status + ")";
        return;
      }
      window.location.href = "/api/auth/oauth2/authorize" + search;
    }
    document.getElementById("authForm").addEventListener("submit", (e) => { e.preventDefault(); submit("signin"); });
    document.getElementById("signupBtn").addEventListener("click", () => submit("signup"));
  </script>
</body>
</html>`;
	return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}

export function renderConsentPage(search: string): Response {
	const params = new URLSearchParams(search);
	const scope = params.get("scope") || "openid profile email";
	const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authorize — Stockroom MCP</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 420px; margin: 4rem auto; padding: 0 1rem; color: #111; }
    h1 { font-size: 1.4rem; }
    .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 1rem; margin: 1rem 0; font-size: 0.9rem; }
    button { width: 100%; padding: 0.7rem; border: 0; border-radius: 6px; background: #111; color: #fff; font-weight: 600; cursor: pointer; }
    button.deny { background: #eee; color: #111; margin-top: 0.6rem; }
    #msg { margin-top: 1rem; color: #b91c1c; font-size: 0.9rem; }
  </style>
</head>
<body>
  <h1>Authorize MCP Access</h1>
  <div class="box">
    <div><strong>Requested scopes:</strong> ${scope.replace(/[<>&"]/g, "")}</div>
  </div>
  <button id="allowBtn">Allow access</button>
  <button id="denyBtn" class="deny">Deny</button>
  <div id="msg"></div>
  <script>
    const msg = document.getElementById("msg");
    async function decide(accept) {
      msg.textContent = "";
      const oauthQuery = window.location.search.replace(/^\\?/, "");
      const res = await fetch("/api/auth/oauth2/consent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accept, oauth_query: oauthQuery }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        msg.textContent = data.message || "Consent failed (" + res.status + ")";
        return;
      }
      const nextUrl = data.url || data.redirectURI;
      if (nextUrl) {
        window.location.href = nextUrl;
      }
    }
    document.getElementById("allowBtn").addEventListener("click", () => decide(true));
    document.getElementById("denyBtn").addEventListener("click", () => decide(false));
  </script>
</body>
</html>`;
	return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}

