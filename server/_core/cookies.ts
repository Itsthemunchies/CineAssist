typescript
import type { CookieOptions, Request } from "express";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

function isIpAddress(host: string) {
  // Basic IPv4 check and IPv6 presence detection.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  return host.includes(":");
}

function isSecureRequest(req: Request) {
  if (req.protocol === "https") return true;

  const forwardedProto = req.headers["x-forwarded-proto"];
  if (!forwardedProto) return false;

  const protoList = Array.isArray(forwardedProto)
    ? forwardedProto
    : forwardedProto.split(",");

  return protoList.some(proto => proto.trim().toLowerCase() === "https");
}

export function getSessionCookieOptions(
  req: Request
): Pick<CookieOptions, "domain" | "httpOnly" | "path" | "sameSite" | "secure"> {
  const hostname = req.hostname;
  const isLocal = LOCAL_HOSTS.has(hostname);
  const isSecure = isSecureRequest(req);

  // In production (manus.space), set domain to parent domain so cookie is shared
  // across all subdomains (e.g., cineassist-xxx.manus.space)
  let domain: string | undefined;
  if (!isLocal && hostname && !isIpAddress(hostname)) {
    // For manus.space subdomains, set domain to manus.space
    if (hostname.includes("manus.space")) {
      domain = ".manus.space";
    } else if (!hostname.startsWith(".")) {
      // For other domains, use parent domain
      const parts = hostname.split(".");
      if (parts.length > 1) {
        domain = `.${parts.slice(-2).join(".")}`;
      }
    }
  }

  console.log("[Cookies] Setting cookie options", { hostname, domain, isLocal, isSecure });

  return {
    domain,
    httpOnly: true,
    path: "/",
    sameSite: isLocal ? "lax" : "none",
    secure: isLocal ? false : true,  // SameSite=None must have Secure=true
  };
}