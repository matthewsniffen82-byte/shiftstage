    function showClubStep(step, focus = true) {
      const form = document.getElementById("venueRequestForm");
      form.dataset.step = String(step);
      for (const section of form.querySelectorAll("[data-club-step]")) {
        section.hidden = Number(section.dataset.clubStep) !== step;
      }
      document.getElementById("clubStepLabel").textContent = "Step " + step + " of 3 · " + ["Club details", "Authorized contact", "Manager login"][step - 1];
      const progress = document.getElementById("clubStepProgress");
      progress.setAttribute("aria-valuenow", String(step));
      for (const [index, segment] of Array.from(progress.children).entries()) {
        segment.classList.toggle("active", index < step);
      }
      if (step === 3) {
        const value = name => form.elements.namedItem(name).value.trim();
        const address = [value("streetAddress"), value("city"), value("state") + " " + value("postalCode")].join(", ");
        document.getElementById("clubReviewListing").textContent = [
          value("venueName"), address, value("publicPhone"), value("website")
        ].filter(Boolean).join("\n");
        document.getElementById("clubReviewContact").textContent = [
          [value("contactName"), value("contactTitle")].join(" · "), value("contactPhone")
        ].join("\n");
      }
      document.getElementById("clubStepBack").hidden = step === 1;
      document.getElementById("venueRequestSubmit").textContent = step === 3 ? "Send club request" : "Continue";
      setVenueRequestStatus("");
      if (focus) {
        const header = document.getElementById("clubStepHeader");
        header.focus({ preventScroll: true });
        header.scrollIntoView({ block: "start" });
      }
    }

    function advanceClubSignup(form) {
      if (document.getElementById("venueRequestSubmit").disabled) return false;
      const step = Number(form.dataset.step || 1);
      const city = form.elements.city;
      const state = form.elements.state;
      city.setCustomValidity(city.value && state.value && city.selectedOptions[0]?.dataset.state !== state.value
        ? "Choose the matching state for this city." : "");
      for (const field of form.querySelectorAll("[data-club-step] :is(input, textarea, select)")) {
        const part = Number(field.closest("[data-club-step]").dataset.clubStep);
        if (part > step) continue;
        if (field.type === "tel") {
          field.setCustomValidity(/^[-+().\s\d]+$/.test(field.value) && field.value.replace(/\D/g, "").length >= 7 ? "" : "Enter a valid phone number.");
        } else if (field.type === "text" && field.required) {
          field.setCustomValidity(field.value.trim().length < field.minLength ? "Complete this field." : "");
        }
        if (!field.validity.valid) {
          if (part !== step) showClubStep(part);
          field.reportValidity();
          return false;
        }
      }
      if (step === 3) return true;
      showClubStep(step + 1);
      return false;
    }

    function parseClubAddress(value, cities) {
      const match = value.trim().match(/^(.+?),\s*([^,]+),\s*([a-z]{2}),?\s+(\d{5}(?:-\d{4})?)(?:,\s*USA)?$/i);
      if (!match) return null;
      const option = cities.find(item => item.value.toLowerCase() === match[2].trim().toLowerCase() && item.dataset.state === match[3].toUpperCase());
      return option ? { street: match[1].trim(), city: option.value, state: option.dataset.state, zip: match[4] } : null;
    }

    function initClubApplication() {
      const form = document.getElementById("venueRequestForm");
      const city = document.getElementById("venueRequestCity");
      const state = document.getElementById("venueRequestState");
      const street = document.getElementById("venueRequestAddress");
      const zip = document.getElementById("venueRequestPostalCode");
      const results = document.getElementById("clubAddressResults");
      const lookup = document.getElementById("clubFindAddress");
      const automatic = document.getElementById("clubSuggestAutomatically");
      let pending, timer;
      function clearSuggestions() {
        clearTimeout(timer);
        pending?.abort();
        pending = null;
        results.replaceChildren();
        lookup.disabled = false;
      }
      function setState(value) {
        state.value = value;
        state.dispatchEvent(new Event("change", { bubbles: true }));
      }
      function applyAddress(address) {
        clearSuggestions();
        street.value = address.street;
        city.value = address.city;
        setState(address.state);
        zip.value = address.zip;
        results.textContent = "Address filled in. Check it before continuing.";
      }
      form.addEventListener("reset", () => {
        clearSuggestions();
        document.getElementById("clubReviewListing").textContent = "";
        document.getElementById("clubReviewContact").textContent = "";
        for (const field of form.querySelectorAll("input, select")) field.setCustomValidity("");
      });
      city.addEventListener("change", () => {
        city.setCustomValidity("");
        setState(city.selectedOptions[0]?.dataset.state || "");
        suggestWhenReady();
      });
      state.addEventListener("change", () => city.setCustomValidity(""));
      function suggestWhenReady() {
        clearSuggestions();
        if (automatic.checked && city.value && street.value.trim().length >= 5 && /\d/.test(street.value)
            && !parseClubAddress(street.value, [...city.options])) {
          timer = setTimeout(() => { if (form.dataset.step === "1" && !form.hidden) lookup.click(); }, 900);
        }
      }
      automatic.addEventListener("change", suggestWhenReady);
      street.addEventListener("input", suggestWhenReady);
      street.addEventListener("change", () => {
        const parsed = parseClubAddress(street.value, [...city.options]);
        if (parsed) applyAddress(parsed);
      });
      for (const edit of form.querySelectorAll("[data-edit-step]")) {
        edit.addEventListener("click", () => {
          if (!document.getElementById("venueRequestSubmit").disabled) showClubStep(Number(edit.dataset.editStep));
        });
      }
      document.getElementById("clubStepBack").addEventListener("click", () => {
        if (!document.getElementById("venueRequestSubmit").disabled) showClubStep(Math.max(1, Number(form.dataset.step) - 1));
      });
      lookup.addEventListener("click", async () => {
        clearSuggestions();
        street.setCustomValidity("");
        if (!city.reportValidity() || !street.reportValidity()) return;
        const controller = new AbortController();
        pending = controller;
        lookup.disabled = true;
        results.textContent = "Checking address…";
        const timeout = setTimeout(() => controller.abort(), 7000);
        try {
          const response = await fetch("/api/venue/address-suggestions", {
            method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ city: city.value, street: street.value }),
          });
          const data = response.ok && await response.json();
          if (pending !== controller) return;
          const matches = (data.matches || []).map(value => parseClubAddress(value, [...city.options])).filter(item => item?.city === city.value);
          results.textContent = matches.length ? "Choose the matching address" : "No suggestion available. Enter the address and ZIP manually.";
          for (const address of matches) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "club-step-secondary";
            button.textContent = [address.street, address.city, address.state + " " + address.zip].join(", ");
            button.addEventListener("click", () => { applyAddress(address); zip.focus(); });
            results.append(button);
          }
        } catch {
          if (pending === controller) results.textContent = "Lookup unavailable. You can still enter the address manually.";
        } finally {
          clearTimeout(timeout);
          if (pending === controller) { pending = null; lookup.disabled = false; }
        }
      });
    }
    initClubApplication();
