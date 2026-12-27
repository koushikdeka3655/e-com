import { call } from "./firebase.js";
import { money, esc } from "./ui.js";

let loading;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  return loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      clearTimeout(timeout);
      script.remove();
      loading = undefined;
      reject(Error("Checkout could not load. Check your connection and try again."));
    };
    const timeout = setTimeout(fail, 15000);
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => {
      clearTimeout(timeout);
      if (window.Razorpay) resolve(window.Razorpay);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
}

export function gatewayPanel(order) {
  return `<section id="upi-qr-panel"><div class="stack panel-box upi-pay">
    <div><span class="kicker">Secure UPI · Razorpay</span><h2>Pay ${money(order.totalAmount)}</h2></div>
    <strong>${esc(order.merchantName)}</strong>
    <p>Choose a UPI app on your phone or scan the QR on your computer. We’ll confirm payment automatically. No screenshot needed.</p>
    <div class="row">
      <button type="button" class="btn" id="gateway-pay">Pay by UPI</button>
      <button type="button" class="under" id="gateway-check">Check payment status</button>
    </div>
    <p role="status" id="gateway-message">If your account was debited, check the status before trying again.</p>
  </div></section>`;
}

export function bindGateway(order) {
  const panel = document.getElementById("upi-qr-panel");
  const pay = panel.querySelector("#gateway-pay");
  const check = panel.querySelector("#gateway-check");
  const message = panel.querySelector("#gateway-message");
  let busy = false, verifying = false, opened = false, stopped = false;
  let timer, attempts = 0, popup;
  const active = () => !stopped && panel.isConnected;
  function render(text) {
    if (!active()) return;
    message.textContent = text;
    pay.disabled = busy || verifying || opened;
    check.disabled = busy;
  }
  function followUp() {
    clearTimeout(timer);
    if (attempts++ < 6 && active()) timer = setTimeout(() => refresh(), 6000);
  }
  function outcome(result) {
    if (result.paid) {
      verifying = true;
      clearTimeout(timer);
      render("Payment verified. Updating your order…");
    } else if (result.pending || verifying) {
      verifying = true;
      render("Waiting for payment confirmation. Don’t pay again. You can check the status here.");
      followUp();
    } else {
      render("Payment hasn’t been confirmed yet. If you’ve been debited, don’t pay again.");
      if (opened) followUp();
    }
  }
  async function refresh(proof) {
    if (!active() || (busy && !proof)) return;
    clearTimeout(timer);
    if (proof) verifying = true;
    busy = true;
    render("Checking payment…");
    try {
      const result = await call(proof ? "gatewayVerify" : "gatewayCheck", { ...proof, id: order.id });
      busy = false;
      outcome(result);
    } catch {
      busy = false;
      render("Unable to confirm payment yet. Check again shortly. If debited, don’t pay again.");
      if (verifying) followUp();
    }
  }
  pay.onclick = async () => {
    if (busy || verifying || opened || !navigator.onLine) return;
    busy = true;
    render("Opening secure checkout…");
    try {
      const Razorpay = await loadCheckout();
      if (!active()) return;
      if (!navigator.onLine) throw Error("Offline");
      const options = await call("gatewayStart", { id: order.id });
      if (!active()) return;
      if (!navigator.onLine || panel.querySelector(".upi-pay").hidden) throw Error("Offline");
      busy = false;
      if (!options.order_id) return outcome(options);
      popup = new Razorpay({
        ...options, name: order.merchantName, description: "Order " + order.id,
        prefill: { email: order.userEmail || "" },
        config: { display: {
          blocks: { banks: { name: "Pay via UPI", instruments: [{ method: "upi" }] } },
          sequence: ["block.banks"], preferences: { show_default_blocks: false },
        } },
        handler: proof => { opened = false; refresh(proof); },
        modal: { ondismiss: () => { opened = false; refresh(); } },
      });
      opened = true;
      render("Complete your payment in Razorpay.");
      popup.open();
    } catch {
      busy = false;
      opened = false;
      render("Checkout is unavailable. Check your payment status before trying again.");
    }
  };
  check.onclick = () => refresh();
  const resume = () => {
    if (document.visibilityState === "visible" && navigator.onLine) refresh();
  };
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("pageshow", resume);
  if (order.gatewayOrderId) refresh();
  return () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("pageshow", resume);
    if (opened) popup?.close?.();
  };
}
