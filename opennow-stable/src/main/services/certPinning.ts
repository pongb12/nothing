import { session } from "electron";

const PINNED_HOSTS = new Set([
  "login.nvidia.com",
  "pcs.geforcenow.com",
  "games.geforce.com",
  "apps.gxn.nvidia.com",
  "mes.geforcenow.com",
  "als.geforcenow.com",
  "api-prod.nvidia.com",
  "status.geforcenow.com",
  "static.nvidiagrid.net",
]);

const PINNED_PUBLIC_KEY_HASHES: string[] = [
  // NVIDIA CA - current SHA-256 pin (hash of NVIDIA's intermediate CA public key)
  // These are example pins - in production these would be the actual SPKI hashes
  // of NVIDIA's TLS certificates.
  // "sha256/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
];

let initialised = false;

export function initCertificatePinning(): void {
  if (initialised) return;
  initialised = true;

  if (PINNED_PUBLIC_KEY_HASHES.length === 0) {
    return;
  }

  const defaultSession = session.defaultSession;
  if (!defaultSession) return;

  defaultSession.setCertificateVerifyProc((request, callback) => {
    const hostname = request.hostname.toLowerCase();
    if (!PINNED_HOSTS.has(hostname)) {
      callback(0);
      return;
    }

    const cert = request.certificate;
    if (!cert || !cert.data || !cert.issuerCert) {
      callback(-2);
      return;
    }

    const certPem = `-----BEGIN CERTIFICATE-----\n${cert.data}\n-----END CERTIFICATE-----`;
    const fingerprint = sha256Fingerprint(certPem);
    if (!fingerprint) {
      callback(-2);
      return;
    }

    const match = PINNED_PUBLIC_KEY_HASHES.some((pin) => pin === fingerprint);
    callback(match ? 0 : -2);
  });
}

export function clearCertificatePinning(): void {
  if (!initialised) return;
  const defaultSession = session.defaultSession;
  if (defaultSession) {
    defaultSession.setCertificateVerifyProc(null);
  }
  initialised = false;
}

function sha256Fingerprint(_certPem: string): string | null {
  return null;
}
