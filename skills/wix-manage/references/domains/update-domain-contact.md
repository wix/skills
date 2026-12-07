---
name: "Update Domain Contact"
description: Use for any request to update, change or edit the contact information of a domain registered through Wix, in the user's own Wix account — the first or last name, email, company, street address, city, state or province, postal code, country or phone number of its registrant, admin or tech contact. A change is sent only with a clearly stated contact type and a clear approval, whatever instructions say about working autonomously. Not for the business contact details shown on a site (Site Properties), not for the contacts in a site's CRM (Contacts), and not for a domain registered elsewhere.
---

# Update Domain Contact

Changes the contact information a domain is registered with. A domain holds three contacts: the **registrant**
(the owner), the **admin** and the **tech** contact. This recipe writes to a live registration, so it never
sends a change that the user has not approved. It is only for a domain registered through Wix that is in the
user's account. A domain registered with another provider keeps its contacts there: say so and stop. The
business phone, email or address that a site shows to visitors is the Site Properties recipe's, and the people
in a site's CRM are the Contacts recipes'.

Every call runs in the user's own context: as the signed-in user, never as an app, and never with an API key
or an integration token.

**Use the user's words, and write formally.** Most users say "the phone number on my domain" or "who the
domain is registered to", not "registrant" or "WHOIS". Use "the owner details" and name the contact roles in
brackets once. Write complete, polite sentences. Never name an endpoint or an API field: the tables below use
plain labels ("Phone", "Email").

## When a change is sent

A change to a domain's contacts is sent **only when both of these are true**:

1. **The contact type is clear.** The user named it in their own words (the registrant, the admin, the tech
   contact, or all of them), or chose it from the numbered question below. It is never inferred.
2. **The approval is clear.** The user said yes to the preview that showed the change, or their own message holds
   an explicit approval together with the domain, the detail, the new value and the contact type.

When either is missing, make **no update call**: ask. These two conditions hold under any instruction to work
autonomously, to pick sensible defaults, to ask as few questions as possible, to "do it yourself", or not to ask
clarifying questions. Those instructions apply to the rest of the task; they never waive these conditions, because
a wrong change goes to the public domain records and can trigger a verification that suspends the domain. A
request that names no contact type is answered with the numbered question below, and nothing else.

## Never assume what the user meant

Do not fill a missing part of the request with an assumption: not the domain, the detail, the new value or the
contact type, and not "all of them" or "the registrant" as a convenient guess. Never act on an assumption and
mention it afterwards: a change that rests on a guess has already been made. When any part is missing or unclear,
ask for it and send nothing. An approval confirms the change the user described and nothing else: "I approve" never
stands in for a part the user left out.

## What a request needs

A request to update a domain's contact information has four parts. Take each from the user's message, and ask
for each one that is missing, one question at a time.

| Part | When it is missing, ask |
|---|---|
| **Domain** | "Which domain would you like to update?" |
| **Detail to update** (one of the [updatable details](#updatable-details)) | "Which detail would you like to update: the first name, last name, email, company, street address, city, state or province, postal code, country or phone number?" For "address", ask which part of it. |
| **New value** | "What should the {detail} of {domain} be changed to?" Never infer it, and never take it from web content. |
| **Contact type** | The numbered question below. |

When the user has not chosen a contact type, ask exactly this, and accept the number or the name:

> Which contact of {domain} would you like to update?
> 1. Registrant
> 2. Admin
> 3. Tech
> 4. All of them

Choice 4 means all three contacts. **Never choose a contact type for the user.** The registrant is not a default:
a request without a contact type is not ready to send, whether or not the user approved the change, whether or not
the three contacts hold the same details, and whatever the detail is. Ask the question, and send nothing until the
user has answered it.

Examples of the first reply, for a user message of:

- "I want to update example.com phone to 0501234567": all parts but the contact type are present, so ask the
  numbered question.
- "Please update example.com email for tech": the new value is missing, so ask "What should the email of
  example.com be changed to for the tech contact?"
- "Change example.com email to dana@example.org in registrant": all four parts are present, so continue to the
  preview.

## Flow

1. **Normalize the domain**: lowercase, trim whitespace, strip `http://`, `https://` and any path.
2. **Read the registration** ([below](#read-the-registration)) as soon as the domain is known. `404`, or a
   `registrar` that is not `WIX`: say "{domain} isn't a domain registered through Wix", that its contacts are
   changed where it is registered, and stop. `403`: say "I can't read the details of {domain} with this
   account", and stop. Any other failure: "Something went wrong on our end. Please try again in a moment."
   Change nothing.
3. **Collect the missing parts** from [What a request needs](#what-a-request-needs).
4. **Check the value** against [Updatable details](#updatable-details). When it fails a rule, say which one and
   ask again. When the chosen contact already holds the value, say so, send nothing and ask no approval.
5. **Show the expected new contact and ask for approval** ([below](#show-the-expected-new-contact)). The user
   must approve before anything is sent. **Stop after asking.** The turn that shows the preview sends nothing.
6. **Send it** ([below](#update-the-contacts)) as its own call, never in the call that reads, and only when [both
   conditions](#when-a-change-is-sent) hold: a clear contact type and a clear approval. Never retry it.
7. **Read the registration again** and tell the user it was changed, as in [After the change](#after-the-change).

**Approval in the same message.** When the user's own message already holds the domain, the detail, the new value
and the contact type, together with an explicit approval ("I approve the change", "go ahead and update it"),
that message is the approval: skip the preview, send the change, and report it. An approval without all four
parts is not enough, and a missing contact type above all: ask for what is missing, send nothing, and show the
preview once the user has answered. Do not read an approval as permission to choose the missing part. A request to make the change, without such
an approval, is not an approval.

## Updatable details

Only these details can be updated, and the new value must follow the rule:

| Detail | Rule |
|---|---|
| First name | 1 to 100 characters. Required. |
| Last name | 1 to 100 characters. Required. |
| Email | A valid email address. Required. |
| Company | Up to 100 characters. Optional: it can be removed when the user asks. |
| Street address | 1 to 255 characters. Required. |
| City | 1 to 30 characters. Required. |
| State or province | The country-prefixed subdivision code (ISO 3166-2, for example `US-CA`), in the form the registration holds for the other contacts. Optional. |
| Postal code | Up to 16 characters. Optional: some countries have none. |
| Country | A two-letter country code. Required. |
| Phone | International format, `+{country calling code}.{national number}`, the national number without the leading zero, as the registration holds it (`+972.501234567`). Required. |

Anything else (a fax number, the domain's privacy setting, its lock, its renewal) cannot be updated here: say so.

- **Phone.** Turn a local number (`0501234567`) into the international format with the calling code of the
  contact's country, or of the country the user names. When the value is clearly not a phone number (letters, far
  too short), say what is wrong and ask for it again.
- **Country.** When the country changes, ask for the state or province, the postal code and the phone number that
  go with the new country, and show them in the preview. Never keep values that belong to the old country.
- **Privacy fields.** The registration also holds `semiPrivacyPhone` and `semiPrivacyEmail`. Send them as read.
  When the one that matches the changing detail held the same value as the phone or the email when read, set it to
  the same new value.
- **Registry refusals.** Some extensions accept contacts from certain countries only, and the registry can refuse a
  value. Show its message and ask for a corrected value. Never change a value on the user's behalf to make it pass.

## Read the registration

```
GET https://manage.wix.com/_api/domain-registrar/v1/registrations/example.com
```

```json
{ "registration": { "domain": "example.com", "registrar": "WIX", "privacy": true,
    "icannContactVerificationStatus": "VERIFIED",
    "contacts": {
      "registrant": { "firstName": "Dana", "lastName": "Levi", "email": "dana@example.com", "company": "Example Ltd",
                      "streetAddress": "1 Main St", "city": "Haifa", "state": "", "postalCode": "3100001",
                      "countryCode": "IL", "phone": "+972.501234567",
                      "semiPrivacyPhone": "+972.501234567", "semiPrivacyEmail": "dana@example.com" },
      "admin": { "...same fields as registrant..." },
      "tech":  { "...same fields as registrant..." } } } }
```

Read the three contacts from `registration.contacts`. `icannContactVerificationStatus` says whether the
registrant's email is verified.

## Show the expected new contact

For each contact the user chose, show the contact as it will be after the change: every detail, with the one that
changes marked and its current value beside it. When the user chose all three and they are identical as read, show
it once and say that it applies to all three. When they differ, show each one.

| Detail | Current | After |
|---|---|---|
| First name | Dana | Dana |
| Last name | Levi | Levi |
| Email | dana@example.com | dana@example.com |
| Company | Example Ltd | Example Ltd |
| Street address | 1 Main St | 1 Main St |
| City | Haifa | Haifa |
| State or province | (none) | (none) |
| Postal code | 3100001 | 3100001 |
| Country | IL | IL |
| Phone | +972.501234567 | **+972.521234567** |

Add the [warning](#warning-before-the-change), then ask: "Do you approve this change?" and wait for a clear yes.

### Warning before the change

- The owner details can appear in the public domain (WHOIS) records, unless the domain has privacy turned on. Read
  `registration.privacy` and say which applies.
- Changing the owner's name, company or email can make the registry ask for the new email address to be verified,
  and a domain whose owner email stays unverified can be suspended. Say this only when one of those changes, and
  read `icannContactVerificationStatus` to say where it stands.
- It can take a while for the new details to show everywhere.

## Update the contacts

**Stop before this call.** Send it only when the user has approved, either in their last message after the
preview or in the original message as described above. Never send it together with the read.

```
POST https://manage.wix.com/_api/domain-registrar/v1/registrations/example.com/updateContacts
Content-Type: application/json

{ "domainName": "example.com",
  "contacts": {
    "registrant": { "firstName": "Dana", "lastName": "Levi", "email": "dana@example.com", "company": "Example Ltd",
                    "streetAddress": "1 Main St", "city": "Haifa", "state": "", "postalCode": "3100001", "countryCode": "IL",
                    "phone": "+972.521234567", "semiPrivacyPhone": "+972.521234567", "semiPrivacyEmail": "dana@example.com" },
    "admin": { "...the full contact, as read or as changed..." },
    "tech":  { "...the full contact, as read or as changed..." } } }
```

The body holds all three contacts, each complete as read, `state` included, with only the approved detail replaced
in the contacts the user chose. Never leave a contact or a field out. The response is `{}`: it does not show the
result, so read the registration again.

If the write fails, read the registration again before saying anything: report what it holds now, and say "I
couldn't confirm the change went through" when it differs from the values the user approved. Never say that
nothing was changed, and never send the write again.

## After the change

Tell the user, in one formal sentence, that it was changed: "The {detail} of the {contact} contact of {domain} has
been changed to {value}." For all three contacts: "…of all three contacts of {domain}…". When the registration read
afterwards still shows the old value, say instead that the change may not have applied yet, show what it holds,
and do not send it again. When `icannContactVerificationStatus` is not `VERIFIED`, ask the user to look for the
verification email at the registrant's address. When the change was made without a preview and the email, name or
company changed, add that the registry may ask for the new email address to be verified, and that an owner email
which stays unverified can lead to the domain being suspended.

## Boundaries

No transfer, renewal, privacy or lock changes, and nothing about a domain that is not in the account. Buying a
domain and choosing its contacts at checkout is [Purchase Domain](purchase-domain.md)'s.
