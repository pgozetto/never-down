import { lookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";

// Everything that is not the public internet: this computer, the home or server network, and special ranges.
const inside = new BlockList();
for (const [ip, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const)
  inside.addSubnet(ip, bits, "ipv4");
const open6 = new BlockList();
open6.addSubnet("2000::", 3, "ipv6");
const closed6 = new BlockList();
// These carry an IPv4 address inside, or are only for documentation.
for (const [ip, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) closed6.addSubnet(ip, bits, "ipv6");

export function isPublic(ip: string): boolean {
  const v = isIP(ip);
  return v === 4 ? !inside.check(ip, "ipv4") : v === 6 && open6.check(ip, "ipv6") && !closed6.check(ip, "ipv6");
}

/** Used while connecting, so the address that was checked is the address that is used. */
export const publicLookup: LookupFunction = (host, options, done) =>
  lookup(host, { ...options, all: true }, (e, found) => {
    if (e) return done(e, "", 4);
    const good = found.filter((a) => isPublic(a.address));
    if (!good.length || good.length !== found.length) return done(new Error("address not allowed"), "", 4);
    if (options.all) done(null, good);
    else done(null, good[0].address, good[0].family);
  });
