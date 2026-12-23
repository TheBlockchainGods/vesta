import { expect, test } from "@playwright/test";

test("the last message can be edited and resent, and a failed resend keeps the old reply", async ({ page }) => {
  const calls: Array<{ messages: Array<{ role: string; content: string }> }> = [];
  let fail = false;
  await page.addInitScript(() => sessionStorage.setItem("venice-chat-credential", "dummy-test-only"));
  await page.route("https://api.venice.ai/**", route => {
    const url = route.request().url();
    if (url.endsWith("/models")) return route.fulfill({ json: { data: [
      { id: "quick", model_spec: { privacy: "private", uncensored: true, pricing: { input: 1, output: 2 } } }] } });
    if (url.endsWith("/rate_limits")) return route.fulfill({ json: { balances: { USD: 10 } } });
    calls.push(route.request().postDataJSON());
    if (fail) return route.fulfill({ status: 500, json: {} });
    return route.fulfill({ contentType: "text/event-stream",
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: "Reply " + calls.length } }] })}\n\ndata: [DONE]\n\n` });
  });
  await page.goto("/");
  await expect(page.locator(".model-pill > button").first()).toBeEnabled();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const replies = page.locator(".assistant .markdown");
  const questions = page.locator(".bubble.user .bubble-text");
  const editor = page.getByRole("textbox", { name: "Edit your message" });

  for (const [index, text] of ["first", "secnod"].entries()) {
    await page.locator(".composer textarea").fill(text);
    await button("Send").click();
    await expect(replies).toHaveCount(index + 1);
    await expect(button("Stop")).toHaveCount(0);
  }
  await expect(button("Edit")).toHaveCount(1);

  await button("Edit").click();
  await editor.fill("discarded");
  await editor.press("Escape");
  await expect(questions).toHaveText(["first", "secnod"]);
  expect(calls).toHaveLength(2);

  await button("Edit").click();
  await editor.fill("second");
  await button("Save and resend").click();
  await expect(replies).toHaveText(["Reply 1", "Reply 3"]);
  await expect(questions).toHaveText(["first", "second"]);
  expect(calls[2].messages.filter(m => m.role !== "system").map(m => m.content)).toEqual(["first", "Reply 1", "second"]);

  fail = true;
  await button("Edit").click();
  await editor.fill("third");
  await button("Save and resend").click();
  await expect(page.locator(".banner")).toBeVisible();
  await expect(replies).toHaveText(["Reply 1", "Reply 3"]);
  await expect(questions).toHaveText(["first", "second"]);
});
