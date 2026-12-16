import { $, esc, modal, close, toast, link } from "./ui.js";
import { call } from "./firebase.js";

export function campaignPage() {
  return `<div class="stack" id="campaign-manager">
    <p>Write an offer, prepare a newsletter and send it to subscribed readers.</p>
    <p id="campaign-config" role="status">Checking email configuration…</p>
    <label>Saved campaigns<select id="campaign-list"><option value="">New campaign</option></select></label>
    <form id="campaign-form" class="stack">
      <label>Offer name<input name="title" maxlength="150" placeholder="e.g. Winter collection"></label>
      <label>Offer details<textarea name="details" maxlength="4000" placeholder="Enter the exact discount, dates and conditions"></textarea></label>
      <button type="button" class="btn outline" id="generate-letter">Write offer email</button>
      <label>Email subject<input name="subject" maxlength="150" required></label>
      <label>Email message<textarea name="body" maxlength="8000" rows="12" required></textarea></label>
      <div class="row">
        <button type="button" class="btn outline" id="preview-letter">Preview</button>
        <button type="button" class="btn outline" id="save-letter">Save draft</button>
        <button type="button" class="btn outline" id="test-letter">Send test to owner</button>
        <button type="button" class="btn" id="send-letter">Send to subscribers</button>
        <button type="button" class="btn outline" id="pause-letter" hidden>Pause sending</button>
      </div>
      <p id="campaign-message" role="status" aria-live="polite"></p>
    </form>
    `+ link("/admin/newsletter", "View subscribers →", "under") + `
  </div>`;
}
export function bindCampaigns() {
  const root = $("#campaign-manager"), form = $("#campaign-form"), list = $("#campaign-list");
  const message = $("#campaign-message"), config = $("#campaign-config");
  const buttons = ["generate-letter", "preview-letter", "save-letter", "test-letter", "send-letter"];
  let settings = {}, campaigns = [], current = "", running = false, working = false, pause = false;
  const say = (s) => { if (root.isConnected) message.textContent = s; };
  function controls() {
    const item = campaigns.find((x) => x.id === current);
    const frozen = item && item.state !== "draft";
    for (const key of buttons) {
      const b = $("#" + key);
      b.disabled = running || working || (frozen && key !== "preview-letter") ||
        (["test-letter", "send-letter"].includes(key) && !settings.sendingConfigured);
    }
    if (frozen && item.state === "sending") {
      $("#send-letter").disabled = running || working || !settings.sendingConfigured;
      $("#send-letter").textContent = "Resume sending";
    } else $("#send-letter").textContent = "Send to subscribers";
    for (const field of form.querySelectorAll("input, textarea")) field.readOnly = Boolean(frozen || running);
    list.disabled = running || working;
    $("#pause-letter").hidden = !running;
  }
  async function reload() {
    const result = await call("newsletterList");
    if (!root.isConnected) return;
    campaigns = result.campaigns;
    list.innerHTML = '<option value="">New campaign</option>' + campaigns.map((x) =>
      `<option value="${esc(x.id)}">${esc(x.title)} · ${esc(x.state)}</option>`).join("");
    list.value = current;
    controls();
  }
  function load(id) {
    current = id;
    const item = campaigns.find((x) => x.id === id);
    form.elements.title.value = item?.title || "";
    form.elements.details.value = item?.details || "";
    form.elements.subject.value = item?.subject || "";
    form.elements.body.value = item?.body || "";
    if (item?.state !== "draft" && item)
      say(item.processed + " / " + item.total + " processed · " + item.sent + " sent · " +
        item.skipped + " skipped · " + item.uncertain + " uncertain.");
    else say("");
    controls();
  }
  function letter() {
    if (!form.reportValidity()) return null;
    return { title: form.elements.title.value.trim(), details: form.elements.details.value.trim(),
      subject: form.elements.subject.value.trim(), body: form.elements.body.value.trim() };
  }
  async function save() {
    const data = letter();
    if (!data) return null;
    const result = await call("newsletterSave", { ...data, ...(current ? { id: current } : {}) });
    current = result.id;
    await reload();
    return current;
  }
  async function action(fn) {
    if (running || working) return;
    working = true; controls();
    try { await fn(); } catch (error) { say(error.message || "Please try again."); }
    finally { working = false; if (root.isConnected) controls(); }
  }
  list.onchange = () => load(list.value);
  $("#generate-letter").onclick = () => action(async () => {
    const title = form.elements.title.value.trim(), details = form.elements.details.value.trim();
    if (!title || !details) return say("Enter an offer name and its exact details first.");
    say("Writing your draft…");
    const result = await call("newsletterDraft", { title, details });
    form.elements.subject.value = result.subject;
    form.elements.body.value = result.body;
    say(result.source === "ai" ? "AI draft ready. Review and edit before sending." :
      "Template draft ready. Connect OPENAI_API_KEY for AI writing.");
  });
  $("#preview-letter").onclick = () => {
    const data = letter();
    if (data) modal("Email preview", `<h3>${esc(data.subject)}</h3><p class="pre">${esc(data.body)}</p>
      <small>An unsubscribe link is added to each email.</small>`);
  };
  $("#save-letter").onclick = () => action(async () => { if (await save()) say("Draft saved."); });
  $("#test-letter").onclick = () => action(async () => {
    const data = letter();
    if (!data) return;
    say("Sending test to the configured Gmail address…");
    await call("newsletterTest", data);
    say("Test email accepted by Gmail.");
  });
  $("#send-letter").onclick = () => action(async () => {
    const item = campaigns.find((x) => x.id === current);
    const resume = item?.state === "sending";
    const data = resume ? null : letter();
    if (!resume && !data) return;
    modal(resume ? "Resume campaign" : "Send offer email",
      `<p>${resume ? "Continue sending this campaign to its remaining subscribers?" :
        "Send this offer to all current VELORA Letters subscribers? Review the subject and message first."}</p>
      <div class="row"><button class="btn outline" data-close>Cancel</button>
      <button class="btn" id="confirm-campaign">Confirm send</button></div>`);
    $("#confirm-campaign").onclick = async () => {
      close();
      if (working || running) return;
      working = true; controls();
      try {
        if (!resume) {
          const id = await save();
          if (!id) return;
          await call("newsletterStart", { id, confirmed: true });
        }
        running = true; working = false; pause = false; controls();
        while (!pause && root.isConnected) {
          const result = await call("newsletterStep", { id: current });
          say(result.processed + " / " + result.total + " processed · " + result.sent +
            " sent · " + result.skipped + " skipped · " + result.uncertain + " uncertain.");
          if (result.deliveryUncertain) {
            say("Delivery is uncertain. Check Gmail Sent before resuming. " + message.textContent);
            break;
          }
          if (result.state === "complete") { say(message.textContent + " Campaign complete."); break; }
          if (result.busy) { say("Another send is in progress. Resume later."); break; }
        }
      } catch (error) { say(error.message + " Check the campaign before resuming."); }
      finally {
        running = false; working = false;
        if (root.isConnected) {
          try { await reload(); } catch { say("Could not refresh campaign status."); }
          controls();
        }
      }
    };
  });
  $("#pause-letter").onclick = () => { pause = true; say("Pausing after the current email…"); };
  form.onsubmit = (event) => event.preventDefault();
  Promise.all([call("newsletterStatus"), reload()]).then(([status]) => {
    if (!root.isConnected) return;
    settings = status;
    config.textContent = (status.sendingConfigured ? "Gmail configured · " + status.sender :
      "Gmail not connected. Configure GMAIL_USER and GMAIL_APP_PASSWORD in Vercel.") +
      (status.aiConfigured ? " · AI drafting configured." : " · AI key not configured.");
    controls();
  }).catch((error) => { config.textContent = error.message || "Email configuration unavailable."; controls(); });
  controls();
}
