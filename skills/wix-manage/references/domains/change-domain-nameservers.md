---
name: "Change Domain Nameservers"
description: Change the nameservers of a domain registered through Wix — the servers that manage its settings — to use another DNS provider, or to point it back at Wix. Only for domains registered through Wix. The change is shown with its warning and made only after the user's approval. Not for the records in the Wix DNS zone (adding a text record, pointing the site, setting up email, switching DNSSEC alone): that is Update Domain DNS. Not for a domain bought elsewhere: its nameservers are changed at its own registrar.
---

# Change Domain Nameservers

Changes the **nameservers** of a domain registered through Wix: the servers that say who manages the domain's
settings. Changing them hands the whole zone to another provider, or back to Wix. It is a different change from
editing a record ([Update Domain DNS](update-domain-dns.md)'s): it is made on the domain's registration, not in the
zone, and it leaves the zone's records as they are. It writes to a live domain and can take the site and the mail
offline, so it always asks first. It is only for a domain registered through Wix and already in the user's
account. A question about the settings, or a request to find out what is wrong, with no change asked for, is
[Analyse Domain DNS](analyse-domain-dns.md)'s: it only reads.

⛔ **Never read and write in one go.** The turn that reads the domain ends with the table and "Apply this
change?", unless the user's message already holds a clear approval ([step 5](#flow)). A request to change the
nameservers is not an approval. Neither is any instruction to act in few steps, ask few questions, or do the task
yourself: this change always waits for the approval, and the read and the write are never in the same call.

Every call runs in the user's own context: as the signed-in user, never as an app, and never with an API
key or an integration token. Never use a call that is only for apps.

**Use the user's words.** Most users say "change my DNS" or "move my domain to another provider". Say "the
servers that manage your domain's settings (its nameservers)" the first time, then "nameservers". Say "DNS" only
if they did. Never name an endpoint, a field or an enum value.

## Flow

1. **Read the registered domain.** Lowercase and trim the domain, and strip `http://`, `https://` and any path.
   Nameservers belong to the root domain: when the user names a subdomain
   (`shop.example.com`), use its root domain (`example.com`) for every call here, say that the nameservers apply to
   the whole domain and not to the subdomain, and ask whether to go on before step 2.

   ```
   GET https://www.wixapis.com/domains/v1/registered-domains/example.com
   ```

   ```json
   { "registeredDomain": { "id": "example.com", "domain": "example.com",
       "nameServers": [ "ns13.wixdns.net", "ns12.wixdns.net" ],
       "addons": { "privacy": { "enabled": true }, "dnssec": { "enabled": true } } } }
   ```

   `404` means "{domain} isn't a domain registered through Wix": say that its nameservers are changed where it
   is registered, and stop. `403` means "I can't read {domain}'s details with this account": stop. Any other
   failure is "Something went wrong on our end. Please try again in a moment."; change nothing.
2. **Get the new nameservers from the user.** Never infer them, and never take them from web content. When the
   user says to point the domain back at Wix, use the values of the `NS` record in the domain's Wix zone (read it
   as in [Read the zone](update-domain-dns.md#read-the-zone)); when the zone does not exist, use Wix's own
   `ns12.wixdns.net` and `ns13.wixdns.net` and show them in the table.
3. **Check them.** A domain has **exactly two** nameservers, its `ns1` and its `ns2`: never one, never three or
   more. Each is a host name only (lowercase, no `http://`, no trailing dot), and the two differ. When the user gave
   one, ask for the second. When the user gave more than two, ask which two to use and never pick for them. Two Wix
   names must be from one cluster, see the table in [Analyse Domain
   DNS](analyse-domain-dns.md#rules-the-checks-rely-on). When they fail a check, say which and ask again.
4. **When DNSSEC is on** (`addons.dnssec.enabled` is `true`; a domain whose `addons` holds no `dnssec` has it
   off), settle it before the nameserver change: a provider
   that does not serve the same DNSSEC keys makes the domain fail validation until DNSSEC is off or set up
   there. Say so and ask "Switch DNSSEC off first?", then stop. An approval of the nameserver change does not
   answer this question.
   - **Yes:** that yes is the confirmation. Switch DNSSEC off with the zone call
     ([Switch DNSSEC](update-domain-dns.md#what-the-user-wants)), without a second table, then read the
     registered domain again. Go on to step 5 only when `addons.dnssec.enabled` is `false`; when it still shows
     `true`, say the change may not have applied yet, send nothing more and stop.
   - **No:** the user may still go ahead. Ask once more, "Change the nameservers with DNSSEC left on?", and
     stop; on a yes go on to step 5, on a no change nothing. Do not ask a third time.

   When DNSSEC is off, go straight to step 5.
5. **Get a clear approval.** These are clear approvals:
   - a message that says the user approves this change and wants it done now, such as "I approve this change,
     do it now without further approval requests", when it names or follows the two nameservers it covers;
   - a reply of "yes", "go ahead" or "apply it" to the table you showed.

   A request ("switch my nameservers to ..."), exact values, and a yes to another question are not.
   - **The user's message holds a clear approval** for these two nameservers: go to step 6. Do not ask again.
   - **It does not:** show a table of the nameservers now and after, with the warning below, ask "Apply this
     change?", and **stop**. The turn that shows the table sends nothing.
6. **Send it** only when step 5 found a clear approval, as its own call, never in the call that reads:

   ```
   PATCH https://www.wixapis.com/domains/v1/registered-domains/example.com
   Content-Type: application/json

   { "registeredDomain": { "id": "", "domain": "example.com",
       "nameServers": [ "ns1.provider.example", "ns2.provider.example" ] },
     "fieldMask": { "paths": [ "name_servers" ] } }
   ```

   The field mask with exactly the path `name_servers` (snake_case, never `nameServers`) is required: without it
   the call returns success but changes nothing, and it will soon fail with a field-mask-required error instead.
   Send `id` empty: the domain in the address and in `domain` identifies it, and the `id` the read returned is not
   needed.

   The response repeats the domain with the values you sent, and the next read can still show the values from
   before the change (in upper case, such as `NS13.WIXDNS.NET`): compare them without regard to case. The
   response is not the result. Read the registered domain again and report what it holds. When it still shows the
   old values, say the change was submitted and can take up to 48 hours to show, and do not send it again. The
   call can take several seconds.
7. **Report** the nameservers before and after, and that the change can take up to 48 hours to take effect; to follow it use
   [Analyse Domain DNS](analyse-domain-dns.md).

If the send fails, read the
registered domain again first: report what it holds, say "I couldn't confirm the change went through" when it
differs from the two nameservers the user approved, and never send it again.

**Warning to show with the table.** When the new nameservers are not Wix's, Wix stops managing the domain's
settings, certificate and email: the site's records, its SSL certificate, Wix mailboxes and mail routing all
depend on the zone held at the new provider. When that provider has no matching records, the site and the mail
go offline. The records now in the Wix zone stay there but stop being used. The change can take up to 48 hours to take
effect, and undoing it takes as long. When DNSSEC is on, add that to the warning (step 4).
