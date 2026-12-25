import { X509Certificate } from 'node:crypto';
import tls from 'node:tls';
import { describe, expect, it } from 'vitest';
import { DAM_INTERMEDIATE_CA } from './dam-certificate.ts';

describe('the certificate dam.gov.bd leaves out', () => {
  it('is signed by a root Node already trusts, and is not out of date', () => {
    const link = new X509Certificate(DAM_INTERMEDIATE_CA);
    const root = tls.rootCertificates.map((pem) => new X509Certificate(pem)).find((cert) => cert.subject === link.issuer);
    expect(root).toBeDefined();
    expect(link.verify(root!.publicKey)).toBe(true);
    expect(Date.parse(link.validTo)).toBeGreaterThan(Date.now());
  });
});
