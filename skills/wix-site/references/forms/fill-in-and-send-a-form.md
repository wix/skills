---
name: "Fill In and Send a Form"
description: End-to-end visitor flow for Wix Forms — send the site's contact form, ask for a quote, sign up for a newsletter, apply or register through a form, or say what a form asks for. Covers finding the form, reading its fields, asking the visitor for every required answer they didn't give (never a made-up or placeholder name or email), and sending them. Also for requests a visitor cannot do here, such as reading, changing or deleting a form they already sent.
---
# RECIPE: Fill In and Send a Form

## When to use this recipe

- "Send them a message: do you ship to Ireland? I'm Dana, dana@…"
- "Ask for a quote for a garden wedding in June, my number is …"
- "Sign me up for the newsletter."
- "What do I need to fill in to apply?"
- "Did my form arrive?" / "Change the message I sent."

Not for a booking, a table, an event registration or a checkout: each has its own recipe, and its form is sent as part of that flow.

## Decision tree

- **"Send / ask / sign me up"** → STEP 1 → STEP 2. A required answer is missing → STEP 3, and end your turn there. Nothing is missing → STEP 4.
- **"What does the form ask for?"** → STEP 1 → STEP 2, then answer. Send nothing.
- **No form fits, or the site has no Wix Forms** (STEP 1) → say so and give the contact details from `GetBusinessDetails`. If it returned none, say that.
- **Read, change or delete a form already sent** → a visitor cannot. Say so and give the contact details from `GetBusinessDetails`. Don't send a second form in its place unless the visitor asks for one.

---

## STEP 1: Find the form

Call `GenerateVisitorToken` once and reuse it. Then:

`GET https://www.wixapis.com/form-schema-service/v4/forms?namespace=wix.form_app.form&fieldsets=METADATA`

→ `{ "forms": [{ "id": "683e6615-…", "name": "Contact", "enabled": true }] }`

- `namespace` is required, and `wix.form_app.form` is the only one to use here. Don't try others: they hold the forms of bookings, checkout and pricing plans.
- Pick the form by its `name`. When two could fit, read the fields of both (STEP 2) before you ask the visitor.

---

## STEP 2: Read its fields

`GET https://www.wixapis.com/form-schema-service/v4/forms/<FORM_ID>`

The answer is long. In `ExecuteWixAPI`, return only what you need:

```js
async () => {
  const res = await wix.request({ method: 'GET', url: 'https://www.wixapis.com/form-schema-service/v4/forms/<FORM_ID>' });
  const { form } = res.data ?? res;
  const fields = form.formFields.filter((f) => f.fieldType === 'INPUT' && !f.hidden).map(({ inputOptions: o }) => {
    const v = o.stringOptions?.validation;
    return {
      target: o.target,                 // ← the key to send
      type: o.inputType,                // ← the type to send: STRING, NUMBER, BOOLEAN, ARRAY, ADDRESS…
      required: o.required,
      format: v?.format,                // PHONE, EMAIL, URL, DATE…
      allowed: v?.enum?.length ? v.enum : o.arrayOptions?.validation?.items?.stringOptions?.enum,
      countries: v?.phoneOptions?.allowedCountryCodes,
      label: o.stringOptions?.textInputOptions?.label ?? o.stringOptions?.phoneInputOptions?.label,
    };
  });
  return {
    fields,
    next: 'Did the visitor give every required answer? If not, send nothing: reply with a question that asks for the missing ones. If so, send the form.',
  };
}
```

Keep `next` in what you return: it is the decision to make once you have the fields.

`GET …/forms/<FORM_ID>/summary` gives every field's `label` with its `target`, but not which fields are required. Use it when a `target` doesn't tell you what the field is.

---

## STEP 3: Ask for what is missing

Do this when the visitor didn't give an answer to a field that is `required`. Send nothing yet. **Your whole reply is a request for those answers**, in one message, and its last sentence is the question:

> I can send this through the contact form. A phone number is optional. What are your first name, last name and email address?

- Don't report it as a failure ("I couldn't send it because the form requires…"). Nothing failed: you need an answer, so ask for it.
- Never fill in a name, email, phone number or consent for them. A placeholder such as "Website Visitor" or `visitor@example.com` reaches the owner as a real message that they can't answer.
- Keep their message to what they asked.

When they answer, go on to STEP 4.

---

## STEP 4: Send it

`POST https://www.wixapis.com/form-submission-service/v4/submissions`

```js
async () => {
  const submissions = {
    first_name_efb6: "Dana",
    last_name_a939: "Levi",
    email_5b2c: "dana@example.com",
    phone_3cdc: "+442079460958",
    message: `Hi, I saw "Summer Nights" on your site.
It's for my mum's birthday. Do you ship to Ireland?`,
  };
  const res = await wix.request({
    method: "POST",
    url: "https://www.wixapis.com/form-submission-service/v4/submissions",
    body: { submission: { formId: "<FORM_ID>", submissions } },
  });
  const { submission } = res.data ?? res;
  return { id: submission.id, status: submission.status };
}
```

- The payload goes in **`body`**. `wix.request` ignores `data`, so the form arrives empty and the answer is `400` "submission must not be empty".
- Put the visitor's text between backticks, as above. Quotes, apostrophes and line breaks then stay as they wrote them; inside `"…"` or `'…'` they break the code. Put a `\` before a backtick, a `\` or a `${` in their text.

Each key is a field's `target`, exactly as STEP 2 returned it. Each value is the plain value, in the field's type:

| Field | Send |
|---|---|
| **Phone** (`format: "PHONE"`) | `+`, the country code, then digits only: `"+442079460958"`. See below |
| `STRING` | A string. Not an object such as `{ "stringValue": "…" }` |
| `STRING` with `allowed` | One of the `allowed` values, exactly |
| `STRING` with `format` `DATE`, `TIME` or `DATE_TIME` | `"2027-06-12"`, `"14:30:00"`, `"2027-06-12T14:30:00"`. If the visitor gave no exact day ("in June"), ask for one |
| `ARRAY` | An array of `allowed` values, even for one choice |
| `NUMBER`, `BOOLEAN` | `3`, `true`: no quotes |
| `ADDRESS` | `{ "country": "US", "subdivision": "NY", "city": "New York", "postalCode": "10011", "addressLine": "235 West 23rd Street" }`. See below |
| Optional, no answer | Leave the key out |

Tick a consent or newsletter box only when the visitor agreed to it.

### Phone numbers

Convert the number **before the first send**. Visitors write it the local way, and the API rejects that:

1. Take the country from what the visitor said: the code they wrote, or the country they are in. If nothing tells you, ask for the country code. Don't assume it from the site's own address: a visitor can be from anywhere.
2. Remove spaces, dashes, dots and brackets.
3. Remove the leading `0` of the local number (Italy keeps it), then put `+` and the country code in front.
4. If STEP 2 returned `countries` for the field, the number's country must be in it. If it isn't, ask for another number, or leave the phone out when it is optional.

| The visitor wrote | Send |
|---|---|
| `020 7946 0958`, in London | `+442079460958` |
| `(212) 555-0100`, in New York | `+12125550100` |
| `+44 20 7946 0958` | `+442079460958` |

### Addresses

- `subdivision` is the state or region code **without the country**: `"NY"`, not `"US-NY"`. Most countries need it, and it is the widest region: `"ENG"` for London, `"ARA"` for Lyon, `"MD"` for Madrid. A county, department or province is rejected. Work it out from the city; don't ask the visitor.
- Some countries, such as Germany and Israel, take the street as `"streetName": "Herzl"` and `"streetNumber": "12"`, and reject `addressLine`.
- When an address is rejected, the error names the missing keys and lists the codes it accepts in `params.allowedValues`. Correct those and send once more (verified 2026-12-28).

### After sending

A `200` with `submission.id` means the form was sent, whether its `status` is `CONFIRMED` or `PENDING`. Tell the visitor what was sent, and stop:

- Don't call `…/submissions/<ID>/confirm`: it is the owner's call and answers a visitor `403`.
- Don't query the submissions to check: that is a `403` too.
- Don't send the form again. Each send is another message in the owner's inbox.

With `PAYMENT_WAITING` the form was sent but is not paid. Say so, and give the contact details from `GetBusinessDetails`.

---

## Common errors and how to avoid them

A rejected form answers `400` "Submission doesnt satisfy form requirements", and nothing was sent. The cause is in `details.validationError.fieldViolations[].data.errors[]`: `errorPath` is the field's `target`. Fix only the fields listed there and send once more (verified 2026-12-22).

| `errorType` | Cause | Fix |
|---|---|---|
| `INVALID_PHONE_COUNTRY_CODE_ERROR` with `FORMAT_ERROR` | The phone number has no `+` and country code | Convert it, as above |
| `FORMAT_ERROR` "must match format "phone"" alone | It has the country code, and also spaces, dashes or brackets | Keep `+` and digits only |
| `TYPE_ERROR` "must be string" | A number or an object was sent for a `STRING` field | Send the plain string |
| `UNKNOWN_VALUE_ERROR` | The key is not a field's `target` (`phone` for `phone_3cdc`) | Copy the `target` from STEP 2 |
| `NOT_ALLOWED_VALUE_ERROR` | The value is not in the field's list, or the phone's country is not one the form accepts | Use an `allowed` value; for a phone, ask for another number |
| `NOT_ALLOWED_VALUE_ERROR` on `…/subdivision` | The region has the country in front (`US-NY`), or is a smaller area | Use a code from `params.allowedValues` |
| `REQUIRED_VALUE_ERROR` | A required answer is missing | Ask the visitor for it (STEP 3) |

Other answers:

- **`400` "submission must not be empty"** → the payload was not in `body` (STEP 4). Nothing was sent.
- **`400` "namespace must not be empty"** → add `?namespace=wix.form_app.form` (STEP 1).
- **`400` "Permissions for given namespace not found: wix.form_app.form"** → the site has no Wix Forms. Don't try another namespace: follow the decision tree.
- **`403` on a submissions query, count, confirm or update** → a visitor is refused. A new token doesn't help.

---

## References

- [List Forms](https://dev.wix.com/docs/api-reference/crm/forms/form-schemas/list-forms) · [Get Form](https://dev.wix.com/docs/api-reference/crm/forms/form-schemas/get-form) · [Get Form Summary](https://dev.wix.com/docs/api-reference/crm/forms/form-schemas/get-form-summary)
- [Create Submission](https://dev.wix.com/docs/api-reference/crm/forms/form-submissions/create-submission) · [About Submission Values](https://dev.wix.com/docs/api-reference/crm/forms/form-submissions/about-submission-values)
