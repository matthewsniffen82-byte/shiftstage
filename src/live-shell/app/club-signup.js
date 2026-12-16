    function updateClubProgress(progress, step, title) {
      const label = document.getElementById(progress.getAttribute("aria-labelledby"));
      label.textContent = `Step ${step} of ${progress.children.length} · ${title}`;
      progress.setAttribute("aria-valuenow", String(step));
      for (const [index, segment] of Array.from(progress.children).entries()) {
        segment.classList.toggle("is-complete", index + 1 < step);
        segment.classList.toggle("is-current", index + 1 === step);
      }
    }

    function showClubStep(step, focus = true) {
      const form = document.getElementById("venueRequestForm");
      form.dataset.step = String(step);
      for (const section of form.querySelectorAll("[data-club-step]")) {
        section.hidden = Number(section.dataset.clubStep) !== step;
      }
      updateClubProgress(document.getElementById("clubStepProgress"), step, ["Club details", "Authorized contact", "Manager login"][step - 1]);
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
      const pasteStatus = document.getElementById("clubPasteStatus");
      function clearPasteStatus() {
        pasteStatus.textContent = "";
      }
      function setState(value) {
        state.value = value;
        state.dispatchEvent(new Event("change", { bubbles: true }));
      }
      form.addEventListener("reset", () => {
        clearPasteStatus();
        document.getElementById("clubReviewListing").textContent = "";
        document.getElementById("clubReviewContact").textContent = "";
        for (const field of form.querySelectorAll("input, select")) field.setCustomValidity("");
      });
      city.addEventListener("change", () => {
        setState(city.selectedOptions[0]?.dataset.state || "");
      });
      state.addEventListener("change", () => {
        city.setCustomValidity("");
        clearPasteStatus();
      });
      street.addEventListener("input", clearPasteStatus);
      zip.addEventListener("input", clearPasteStatus);
      street.addEventListener("change", () => {
        const parsed = parseClubAddress(street.value, [...city.options]);
        if (!parsed) return;
        street.value = parsed.street;
        city.value = parsed.city;
        setState(parsed.state);
        zip.value = parsed.zip;
        pasteStatus.textContent = "Address filled in. Check it before continuing.";
      });
      for (const edit of form.querySelectorAll("[data-edit-step]")) {
        edit.addEventListener("click", () => {
          if (!document.getElementById("venueRequestSubmit").disabled) showClubStep(Number(edit.dataset.editStep));
        });
      }
      document.getElementById("clubStepBack").addEventListener("click", () => {
        if (!document.getElementById("venueRequestSubmit").disabled) showClubStep(Math.max(1, Number(form.dataset.step) - 1));
      });
    }
    initClubApplication();
