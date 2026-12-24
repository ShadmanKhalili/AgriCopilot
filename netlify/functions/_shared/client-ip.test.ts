import { describe, expect, it } from 'vitest';
import { addressGroup } from './client-ip.ts';

describe('addressGroup', () => {
  it('counts a whole IPv6 /64 as one address, however it is written', () => {
    const group = addressGroup('2401:0db8:12:34:aaaa:bbbb:cccc:dddd');
    expect(group).toBe('2401:db8:12:34::/64');
    expect(addressGroup('2401:db8:12:34::1')).toBe(group);
    expect(addressGroup('2401:DB8:12:34:1:2:3:4%eth0')).toBe(group);
    expect(addressGroup('2401:db8:12:35::1')).not.toBe(group);
    expect(addressGroup('2401:db8::1')).toBe('2401:db8:0:0::/64');
  });
  it('leaves IPv4 alone', () => {
    expect(addressGroup('103.4.5.6')).toBe('103.4.5.6');
    expect(addressGroup('::ffff:103.4.5.6')).toBe('103.4.5.6');
  });
});
