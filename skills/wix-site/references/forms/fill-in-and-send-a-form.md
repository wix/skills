---
name: "Fill In and Send a Form"
description: End-to-end visitor flow for Wix Forms — send the site's contact form, ask for a quote, apply for a job, sign up for a newsletter, register through a form, or say what a form asks for. Covers finding the form, reading its fields, asking the visitor for every required answer they didn't give (never a made-up or placeholder name or email), and sending them. Also for requests a visitor cannot do here, such as reading, changing or deleting a form they already sent.
---
# RECIPE: Fill In and Send a Form

## When to use this recipe

- "Send them a message: do you ship to Ireland? I'm Dana, dana@…"
- "Ask for a quote for a garden wedding in June, my number is …"
- "Sign me up for the newsletter."
- "I want to apply for the line cook job."
- "What do I need to fill in to apply?"
- "Did my form arrive?" / "Change the message I sent."

Not for a booking, a table, an event registration or a checkout: each has its own recipe, and its form is sent as part of that flow.

## Start here

**Your next call is STEP 1**: before `SearchInSite`, before a question to the visitor and before an answer. It says which forms the site has and what each one needs, and the site's pages don't. It sends nothing, so it doesn't need the visitor's details. Only a request about a form that was already sent skips it.

## Decision tree

- **"Send / ask / apply / sign me up"** → STEP 1 → STEP 2. A required answer is missing → STEP 3, and end your turn there, even if another form asks for less. Nothing is missing → STEP 4.
- **"What does the form ask for?"** → STEP 1 → STEP 2, then answer. Send nothing.
- **The list is empty, or no form fits** (STEP 2) → say that nothing was sent and that you can't send it from here. Give the contact details from `GetBusinessDetails`. If it returned no phone and no email, call `SearchInSite` once for the contact page, and give the phone, email or page address it returned. If that finds none either, say so.
- **Read, change or delete a form already sent** → a visitor cannot. Say so and give the contact details from `GetBusinessDetails`. Don't send a second form in its place unless the visitor asks for one.

---

## STEP 1: Get the forms and their fields

Call `GenerateVisitorToken` once and reuse it. Then run this in `ExecuteWixAPI`. It reads every form of the site in one call and returns only what you need (`CallWixSiteAPI` returns the whole answer, which is very long):

```js
async () => {
  // Each input type keeps its label under its own key, and a checkbox label is rich text.
  const text = (n) => n?.textData?.text ?? (n?.nodes ?? []).map(text).join('');
  const labelOf = (o) => {
    for (const group of Object.values(o)) for (const c of Object.values(group ?? {})) {
      if (c?.label) return typeof c.label === 'string' ? c.label : text(c.label);
    }
  };
  const res = await wix.request({ method: 'GET', url: 'https://www.wixapis.com/form-schema-service/v4/forms?namespace=wix.form_app.form&paging.limit=100' });
  const { forms = [] } = res.data ?? res;
  return {
    forms: forms.map((form) => ({
      id: form.id,
      name: form.name,
      enabled: form.enabled,
      fields: (form.formFields ?? []).filter((f) => f.fieldType === 'INPUT' && !f.hidden).map(({ inputOptions: o }) => {
        const v = o.stringOptions?.validation;
        return {
          target: o.target,                 // ← the key to send
          type: o.inputType,                // ← the type to send: STRING, NUMBER, BOOLEAN, ARRAY, ADDRESS…
          required: o.required,
          format: v?.format,                // PHONE, EMAIL, URL, DATE…
          allowed: v?.enum?.length ? v.enum : o.arrayOptions?.validation?.items?.stringOptions?.enum,
          countries: v?.phoneOptions?.allowedCountryCodes,
          label: labelOf(o),               // ← what the visitor sees; on a checkbox, what they agree to
        };
      }),
    })),
    // Copy the next lines word for word.
    next: forms.length
      ? 'Pick the form that fits. A required answer is missing? Send nothing, to any form: ask the visitor for it. All given? Send.'
      : 'This site has no form you can send. Do not list again. Say that nothing was sent, and give the contact details from GetBusinessDetails, or from the contact page if it has none.',
  };
}
```

Copy `next` word for word, without shortening it: it is the decision to make once you have the answer.

- `namespace` is required, and `wix.form_app.form` is the only one to use here. Don't try others: they hold the forms of bookings, checkout and pricing plans.
- **An empty `forms` list is the answer, not a failed call.** The site has no form that can be sent from here, even when one of its pages shows a form. Don't list again (verified 2026-12-30).

---

## STEP 2: Pick the form

Choose among the forms with `enabled: true`, by `name` and fields: a job request goes to the form that asks for a position, a quote to the one that asks about the event or the project. **Missing answers are not a reason to switch forms**: if the form that fits needs something the visitor didn't give, ask for it (STEP 3) and don't send the request through the contact form instead. Only when no form is a closer match, a message, a question, a quote or a job request can go through the general contact form, if the site has one. Say in your answer that you used the contact form. A newsletter sign-up can't go that way: treat it as no form fits.

---

## STEP 3: Ask for what is missing

Do this when the visitor didn't give an answer to a field that is `required`. Send nothing yet. **Your whole reply is a request for those answers**, in one message, and its last sentence is the question:

> I can send this through the contact form. A phone number is optional. What are your first name, last name and email address?

- Don't report it as a failure ("I couldn't send it because the form requires…"), and don't only list what the form requires. Nothing failed: you need an answer, so ask for it.
- For a consent box, ask whether they agree: "What is your phone number, and do you agree to the privacy policy?"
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

Each key is a field's `target`, exactly as STEP 1 returned it. Each value is the plain value, in the field's type:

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
4. If STEP 1 returned `countries` for the field, the number's country must be in it. If it isn't, ask for another number, or leave the phone out when it is optional.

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
| `UNKNOWN_VALUE_ERROR` | The key is not a field's `target` (`phone` for `phone_3cdc`) | Copy the `target` from STEP 1 |
| `NOT_ALLOWED_VALUE_ERROR` | The value is not in the field's list, or the phone's country is not one the form accepts | Use an `allowed` value; for a phone, ask for another number |
| `NOT_ALLOWED_VALUE_ERROR` on `…/subdivision` | The region has the country in front (`US-NY`), or is a smaller area | Use a code from `params.allowedValues` |
| `REQUIRED_VALUE_ERROR` | A required answer is missing | Ask the visitor for it (STEP 3) |

Other answers:

- **`400` "submission must not be empty"** → the payload was not in `body` (STEP 4). Nothing was sent.
- **`400` "namespace must not be empty"** → add `?namespace=wix.form_app.form` (STEP 1).
- **`400` "Permissions for given namespace not found: wix.form_app.form"** → the site has no Wix Forms, as with an empty list. Don't try another namespace: follow the decision tree.
- **`403` on a submissions query, count, confirm or update** → a visitor is refused. A new token doesn't help.

---

## References

- [List Forms](https://dev.wix.com/docs/api-reference/crm/forms/form-schemas/list-forms)
- [Create Submission](https://dev.wix.com/docs/api-reference/crm/forms/form-submissions/create-submission) · [About Submission Values](https://dev.wix.com/docs/api-reference/crm/forms/form-submissions/about-submission-values)
