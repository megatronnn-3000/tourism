// Everything here is an enhancement. Content, links and language versions are
// all in the HTML already.

const menuToggle = document.querySelector("[data-menu-toggle]");
const navPanel = document.querySelector("[data-nav-panel]");

function setMenu(open) {
  navPanel.classList.toggle("is-open", open);
  menuToggle.setAttribute("aria-expanded", String(open));
}

menuToggle.addEventListener("click", () => {
  const open = menuToggle.getAttribute("aria-expanded") !== "true";
  setMenu(open);
  // The panel comes before the button in the page, so hand focus over.
  if (open) navPanel.querySelector("a").focus();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && navPanel.classList.contains("is-open")) {
    setMenu(false);
    menuToggle.focus();
  }
});

document.addEventListener("click", (event) => {
  if (!event.target.closest(".site-header")) setMenu(false);
});

function statusSetter(form, element) {
  const messages = { pending: form.dataset.msgSending, success: form.dataset.msgSuccess, error: form.dataset.msgError };
  return (state) => {
    element.textContent = messages[state];
    element.dataset.state = state;
    element.hidden = false;
  };
}

const form = document.querySelector("[data-enquiry-form]");
if (form) {
  const destination = form.querySelector("[data-destination]");
  const wanted = new URLSearchParams(location.search).get("tour");
  const match = [...destination.options].find((option) => wanted && option.dataset.tour === wanted);
  if (match) destination.value = match.value;

  // Switching language keeps the chosen journey.
  const languageLinks = document.querySelectorAll("[data-language]");
  const syncLanguageLinks = () => {
    const tour = destination.selectedOptions[0]?.dataset.tour;
    languageLinks.forEach((link) => {
      link.search = tour ? `?tour=${tour}` : "";
    });
  };
  destination.addEventListener("change", syncLanguageLinks);
  syncLanguageLinks();
  // The back button restores the form's previous values after this script ran.
  window.addEventListener("pageshow", syncLanguageLinks);

  const travelFrom = form.querySelector("[data-travel-from]");
  const travelTo = form.querySelector("[data-travel-to]");
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  travelFrom.min = today;
  travelTo.min = today;

  travelFrom.addEventListener("change", () => {
    travelTo.min = travelFrom.value || today;
    if (travelTo.value && travelTo.value < travelTo.min) travelTo.value = "";
  });

  const setStatus = statusSetter(form, form.querySelector("[data-form-status]"));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = form.querySelector("button[type='submit']");
    submitButton.disabled = true;
    setStatus("pending");

    try {
      const response = await fetch(form.action, {
        method: "POST",
        headers: { Accept: "application/json" },
        body: new FormData(form)
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.message);
      form.reset();
      syncLanguageLinks();
      travelTo.min = today;
      setStatus("success");
    } catch (error) {
      setStatus("error");
    } finally {
      submitButton.disabled = false;
    }
  });
}

const reviewForm = document.querySelector("[data-review-form]");
if (reviewForm) {
  const setStatus = statusSetter(reviewForm, reviewForm.querySelector("[data-review-status]"));

  reviewForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = reviewForm.querySelector("button[type='submit']");
    submitButton.disabled = true;
    setStatus("pending");

    try {
      const payload = Object.fromEntries(new FormData(reviewForm));
      payload.language = document.documentElement.lang;

      const response = await fetch(reviewForm.action, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.message);
      reviewForm.reset();
      setStatus("success");
    } catch (error) {
      // The status line stays deliberately vague; the console carries the reason.
      console.error("Review submission failed:", error);
      setStatus("error");
    } finally {
      submitButton.disabled = false;
    }
  });
}
