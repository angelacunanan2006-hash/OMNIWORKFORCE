/**
 * TLS settings for the hosted Postgres connection.
 *
 * By default the connection is encrypted but the server's certificate is not checked
 * (`rejectUnauthorized: false`), because the database provider signs with its own certificate
 * authority that Node does not know. To also prove that the other end really is the database
 * (and not someone in the middle), put the provider's CA certificate in `DATABASE_SSL_CA`
 * (the text of the .crt file; `\n` written as a literal backslash-n is accepted). The
 * connection then verifies the certificate chain and the host name. See docs/security.md.
 */

export function normalizePem(value) {
  const text = String(value || "").trim().replace(/\\n/g, "\n");
  return /-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(text) ? text : "";
}

function withoutSslParams(rawUrl) {
  const [base, ...rest] = String(rawUrl).split("?");
  if (!rest.length) return rawUrl;
  const kept = rest
    .join("?")
    .split("&")
    .filter((pair) => !/^(sslmode|sslrootcert|sslcert|sslkey)=/i.test(pair));
  return kept.length ? `${base}?${kept.join("&")}` : base;
}

export function poolSslSettings(rawUrl, useSsl, caPem) {
  if (!useSsl) return { connectionString: rawUrl, ssl: false, verified: false };
  const ca = normalizePem(caPem);
  if (!ca) return { connectionString: rawUrl, ssl: { rejectUnauthorized: false }, verified: false };
  // The explicit CA below must win over any sslmode written inside the URL.
  return { connectionString: withoutSslParams(rawUrl), ssl: { ca, rejectUnauthorized: true }, verified: true };
}
