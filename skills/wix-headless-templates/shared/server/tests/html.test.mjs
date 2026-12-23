import assert from "node:assert/strict";
import { test } from "node:test";
import { html, json, trusted } from "../server/document.mjs";

test("html escapes a value in text and in a quoted attribute", () => {
  const name = `<script>alert("x")</script> & 'co'`;

  assert.equal(
    String(html`<h1 title="${name}">${name}</h1>`),
    `<h1 title="&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;co&#39;">&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;co&#39;</h1>`,
  );
});

test("html places nested html and arrays of it as they are, escaped once", () => {
  const options = [{ label: "S & M" }, { label: "<L>" }];

  assert.equal(
    String(html`<ul>${options.map((option) => html`<li>${option.label}</li>`)}</ul>`),
    "<ul><li>S &amp; M</li><li>&lt;L&gt;</li></ul>",
  );
});

test("html escapes the items of an array that are not html", () => {
  assert.equal(String(html`<p>${["<b>", html`<i>ok</i>`]}</p>`), "<p>&lt;b&gt;<i>ok</i></p>");
});

test("html adds nothing for null, undefined and false, and writes 0", () => {
  assert.equal(String(html`<p>${null}${undefined}${false}${0}</p>`), "<p>0</p>");
});

test("trusted places HTML as it is", () => {
  assert.equal(String(html`<div>${trusted("<p>Hand <em>made</em></p>")}</div>`), "<div><p>Hand <em>made</em></p></div>");
});

test("json cannot close the script element it sits in", () => {
  const data = json({ note: "</script><script>alert(1)</script>", quote: `"` });

  assert.equal(String(data).includes("</script>"), false);
  assert.deepEqual(JSON.parse(String(html`${data}`)), { note: "</script><script>alert(1)</script>", quote: `"` });
});

test("a string that looks like html's output is still escaped", () => {
  assert.equal(String(html`${String(html`<b>x</b>`)}`), "&lt;b&gt;x&lt;/b&gt;");
});
