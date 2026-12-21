const ANALYTICS_ENDPOINT = "/api/analytics";

document.addEventListener("DOMContentLoaded", () => {
    document.body.classList.add("js-enabled");

    const customCursor = document.getElementById("customCursor");
    const cursorTrail = document.getElementById("cursorTrail");
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (customCursor && finePointer.matches) {
        document.body.classList.add("custom-cursor-enabled");
        const trailDots = [];
        let lastTrailTime = 0;

        document.addEventListener("pointermove", (event) => {
            if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
            if (event.target instanceof Element
                && event.target.closest('input, textarea, select, [contenteditable="true"]')) {
                customCursor.classList.remove("is-visible");
                return;
            }
            customCursor.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0) translate(-50%, -50%)`;
            customCursor.classList.add("is-visible");

            const now = performance.now();
            if (!cursorTrail || reducedMotion.matches || now - lastTrailTime < 24) return;
            lastTrailTime = now;

            const dot = document.createElement("span");
            dot.className = "cursor-trail-dot";
            dot.style.left = `${event.clientX}px`;
            dot.style.top = `${event.clientY}px`;
            cursorTrail.append(dot);
            trailDots.push(dot);
            dot.addEventListener("animationend", () => {
                dot.remove();
                const dotIndex = trailDots.indexOf(dot);
                if (dotIndex !== -1) trailDots.splice(dotIndex, 1);
            }, { once: true });

            if (trailDots.length > 48) trailDots.shift().remove();
        });
        document.addEventListener("pointerleave", () => customCursor.classList.remove("is-visible"));
        window.addEventListener("blur", () => customCursor.classList.remove("is-visible"));
    }

    const menuToggle = document.querySelector(".menu-toggle");
    const navigation = document.getElementById("primary-navigation");

    function closeMenu({ restoreFocus = false } = {}) {
        if (!menuToggle || !navigation) return;
        menuToggle.setAttribute("aria-expanded", "false");
        menuToggle.setAttribute("aria-label", "Open navigation menu");
        navigation.classList.remove("is-open");
        if (restoreFocus) menuToggle.focus();
    }

    if (menuToggle && navigation) {
        menuToggle.addEventListener("click", () => {
            const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
            menuToggle.setAttribute("aria-expanded", String(!isOpen));
            menuToggle.setAttribute("aria-label", isOpen ? "Open navigation menu" : "Close navigation menu");
            navigation.classList.toggle("is-open", !isOpen);
        });

        navigation.querySelectorAll('a[href^="#"]').forEach((link) => {
            link.addEventListener("click", (event) => {
                const target = document.getElementById(link.getAttribute("href").slice(1));
                if (!target) return;

                event.preventDefault();
                closeMenu();
                target.setAttribute("tabindex", "-1");
                target.focus({ preventScroll: true });
                history.pushState(null, "", link.getAttribute("href"));
                const headerHeight = document.querySelector(".site-header").getBoundingClientRect().height;
                const top = target.getBoundingClientRect().top + window.scrollY - headerHeight - 12;
                window.scrollTo({
                    top: Math.max(0, top),
                    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
                });
            });
        });

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape") closeMenu({ restoreFocus: true });
        });

        document.addEventListener("click", (event) => {
            if (navigation.classList.contains("is-open")
                && !navigation.contains(event.target)
                && !menuToggle.contains(event.target)) {
                closeMenu();
            }
        });
    }

    const revealItems = document.querySelectorAll(".reveal");
    if ("IntersectionObserver" in window) {
        const revealObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    entry.target.classList.add("is-visible");
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.12 });
        revealItems.forEach((item) => revealObserver.observe(item));
    } else {
        revealItems.forEach((item) => item.classList.add("is-visible"));
    }

    const sections = Array.from(document.querySelectorAll("main section[id]"));
    const navLinks = document.querySelectorAll('.primary-navigation a[href^="#"]');
    const siteHeader = document.querySelector(".site-header");
    let previousScrollY = window.scrollY;
    let activeUpdatePending = false;
    siteHeader?.classList.toggle("is-nav-hidden", previousScrollY > 48);

    function updateActiveNavigation() {
        const currentScrollY = window.scrollY;
        if (currentScrollY <= 48) siteHeader?.classList.remove("is-nav-hidden");
        else if (currentScrollY > previousScrollY + 3) siteHeader?.classList.add("is-nav-hidden");
        else if (currentScrollY < previousScrollY - 3) siteHeader?.classList.remove("is-nav-hidden");
        previousScrollY = currentScrollY;

        const headerHeight = siteHeader?.getBoundingClientRect().height || 0;
        const marker = window.scrollY + headerHeight + 120;
        let currentId = sections[0]?.id || "";
        sections.forEach((section) => {
            if (section.offsetTop <= marker) currentId = section.id;
        });

        navLinks.forEach((link) => {
            const isCurrent = link.getAttribute("href") === `#${currentId}`;
            link.classList.toggle("active", isCurrent);
            if (isCurrent) link.setAttribute("aria-current", "location");
            else link.removeAttribute("aria-current");
        });
        activeUpdatePending = false;
    }

    window.addEventListener("scroll", () => {
        if (activeUpdatePending) return;
        activeUpdatePending = true;
        window.requestAnimationFrame(updateActiveNavigation);
    }, { passive: true });
    updateActiveNavigation();

    const year = document.getElementById("currentYear");
    if (year) year.textContent = String(new Date().getFullYear());

    const githubCalendar = document.getElementById("githubCalendar");
    const githubStatus = document.getElementById("githubDataStatus");
    if (githubCalendar && githubStatus) {
        const contributionUrl = "https://github-contributions-api.jogruber.de/v4/David-Kimath1?y=last";
        const contributionTotal = document.getElementById("githubContributions");
        const longestStreak = document.getElementById("githubLongestStreak");
        const monthLabels = document.getElementById("githubMonths");

        function getLongestStreak(days) {
            let longest = 0;
            let current = 0;
            days.forEach((day) => {
                current = day.count > 0 ? current + 1 : 0;
                longest = Math.max(longest, current);
            });
            return longest;
        }

        function renderContributionCalendar(days) {
            const months = new Set();
            const calendar = document.createDocumentFragment();
            const monthFragment = document.createDocumentFragment();
            const numberFormat = new Intl.NumberFormat();
            const dateFormat = new Intl.DateTimeFormat(undefined, {
                year: "numeric",
                month: "long",
                day: "numeric"
            });

            days.forEach((day, index) => {
                const date = new Date(`${day.date}T00:00:00`);
                const cell = document.createElement("span");
                const level = Number.isInteger(day.level) ? Math.min(4, Math.max(0, day.level)) : 0;
                cell.className = "github-day";
                cell.dataset.level = String(level);
                cell.title = `${numberFormat.format(day.count)} contribution${day.count === 1 ? "" : "s"} on ${dateFormat.format(date)}`;
                calendar.append(cell);

                const monthKey = day.date.slice(0, 7);
                const weekIndex = Math.floor(index / 7);
                if (!months.has(monthKey)) {
                    months.add(monthKey);
                    const month = document.createElement("span");
                    month.textContent = new Intl.DateTimeFormat(undefined, { month: "short" }).format(date);
                    month.style.left = `${(weekIndex / 53) * 100}%`;
                    monthFragment.append(month);
                }
            });

            githubCalendar.replaceChildren(calendar);
            monthLabels?.replaceChildren(monthFragment);
            githubCalendar.setAttribute(
                "aria-label",
                `${numberFormat.format(days.reduce((sum, day) => sum + day.count, 0))} GitHub contributions over the last year`
            );
        }

        fetch(contributionUrl, { cache: "no-store", headers: { Accept: "application/json" } })
            .then((response) => {
                if (!response.ok) throw new Error(`GitHub activity service returned ${response.status}`);
                return response.json();
            })
            .then((data) => {
                if (!Array.isArray(data.contributions) || data.contributions.length === 0
                    || !data.contributions.every((day) => typeof day.date === "string"
                        && Number.isFinite(day.count) && day.count >= 0)) {
                    throw new Error("GitHub activity service returned an invalid contribution calendar");
                }

                const days = data.contributions;
                const total = days.reduce((sum, day) => sum + day.count, 0);
                renderContributionCalendar(days);
                contributionTotal.textContent = new Intl.NumberFormat().format(total);
                longestStreak.textContent = String(getLongestStreak(days));
                githubStatus.textContent = "Loaded from public GitHub contribution data; recent activity may take time to appear.";
            })
            .catch((error) => {
                console.error("Unable to load GitHub contribution data:", error);
                githubStatus.classList.add("is-error");
                githubStatus.textContent = "GitHub activity could not be loaded. Visit the profile to check the latest activity.";
                githubCalendar.setAttribute("aria-label", "GitHub contribution activity could not be loaded");
            });
    }

    const contactForm = document.getElementById("contactForm");
    if (contactForm) {
        const nameInput = document.getElementById("name");
        const emailInput = document.getElementById("email");
        const messageInput = document.getElementById("message");
        const formMessage = document.getElementById("formMessage");
        let formMessageTimer = null;
        let formMessageFadeTimer = null;

        function clearFormMessageTimers() {
            window.clearTimeout(formMessageTimer);
            window.clearTimeout(formMessageFadeTimer);
            formMessageTimer = null;
            formMessageFadeTimer = null;
        }

        function scheduleSuccessMessageDismissal() {
            clearFormMessageTimers();
            formMessageTimer = window.setTimeout(() => {
                formMessage.classList.add("is-fading");
                formMessageFadeTimer = window.setTimeout(() => {
                    formMessage.textContent = "";
                    formMessage.removeAttribute("data-state");
                    formMessage.classList.remove("is-fading");
                    formMessageFadeTimer = null;
                }, 350);
            }, 4000);
        }

        const fields = [
            { input: nameInput, error: document.getElementById("nameError"), label: "Name" },
            { input: emailInput, error: document.getElementById("emailError"), label: "Email address" },
            { input: messageInput, error: document.getElementById("messageError"), label: "Message" }
        ];

        function clearFieldError(field) {
            field.error.textContent = "";
            field.input.removeAttribute("aria-invalid");
        }

        function setFieldError(field, message) {
            field.error.textContent = message;
            field.input.setAttribute("aria-invalid", "true");
        }

        function validateForm() {
            let firstInvalidField = null;
            fields.forEach(clearFieldError);
            clearFormMessageTimers();
            formMessage.classList.remove("is-fading");
            formMessage.textContent = "";
            formMessage.removeAttribute("data-state");

            const name = nameInput.value.trim();
            const email = emailInput.value.trim();
            const message = messageInput.value.trim();

            if (!name) setFieldError(fields[0], "Please enter your name.");
            else if (name.length > 100) setFieldError(fields[0], "Please keep your name under 100 characters.");

            if (!email) setFieldError(fields[1], "Please enter your email address.");
            else if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                setFieldError(fields[1], "Please enter a valid email address.");
            }

            if (!message) setFieldError(fields[2], "Please enter a message.");
            else if (message.length > 5000) setFieldError(fields[2], "Please keep your message under 5,000 characters.");

            firstInvalidField = fields.find((field) => field.input.hasAttribute("aria-invalid"));
            if (firstInvalidField) {
                firstInvalidField.input.focus();
                return null;
            }
            return { name, email, message };
        }

        fields.forEach((field) => {
            field.input.addEventListener("input", () => {
                if (field.input.hasAttribute("aria-invalid")) clearFieldError(field);
            });
        });

        const submitButton = document.getElementById("submitBtn");
        const submitButtonLabel = submitButton?.querySelector("span");
        const contactLoadingOverlay = document.getElementById("contactLoadingOverlay");

        function setSubmitting(isSubmitting) {
            contactForm.classList.toggle("is-submitting", isSubmitting);
            contactLoadingOverlay?.setAttribute("aria-hidden", String(!isSubmitting));
            if (!submitButton) return;
            submitButton.disabled = isSubmitting;
            submitButton.classList.toggle("is-loading", isSubmitting);
            submitButton.setAttribute("aria-busy", String(isSubmitting));
            if (submitButtonLabel) submitButtonLabel.textContent = isSubmitting ? "Sending…" : "Send message";
        }

        let isSubmitting = false;

        contactForm.addEventListener("submit", (event) => {
            event.preventDefault();
            if (isSubmitting) return;

            const values = validateForm();
            if (!values) return;

            isSubmitting = true;
            formMessage.textContent = "Sending your message…";
            formMessage.setAttribute("data-state", "pending");
            setSubmitting(true);
            const submissionStartedAt = performance.now();

            fetch(contactForm.dataset.endpoint || contactForm.getAttribute("action") || "/api/contact", {
                method: "POST",
                headers: {
                    "Accept": "application/json",
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(values)
            })
                .then(async (response) => {
                    let result;
                    try {
                        result = await response.json();
                    } catch {
                        throw new Error("The contact service returned an unreadable response.");
                    }

                    if (!response.ok || result.saved !== true) {
                        throw new Error(
                            typeof result.message === "string" && result.message.length <= 240
                                ? result.message
                                : "The contact service could not save the message."
                        );
                    }

                    window.trackPortfolioEvent?.("trackContactSubmission");

                    const remainingSpinnerTime = Math.max(0, 3000 - (performance.now() - submissionStartedAt));
                    if (remainingSpinnerTime > 0) {
                        await new Promise((resolve) => window.setTimeout(resolve, remainingSpinnerTime));
                    }

                    contactForm.reset();

                    if (!result.notificationAccepted) {
                        formMessage.textContent = "Your message was saved, but the notification email could not be submitted. Please email me directly if your message is urgent.";
                        formMessage.setAttribute("data-state", "warning");
                    } else if (result.confirmationAccepted === false) {
                        formMessage.textContent = "Your message was saved and the notification was submitted, but we couldn't submit a confirmation email.";
                        formMessage.setAttribute("data-state", "warning");
                    } else if (result.confirmationAccepted === null) {
                        formMessage.textContent = "Your message was saved and the notification was submitted, but confirmation-email status could not be verified.";
                        formMessage.setAttribute("data-state", "warning");
                    } else {
                        formMessage.textContent = "Message sent successfully. Your message was saved and confirmation emails were submitted.";
                        formMessage.setAttribute("data-state", "success");
                        scheduleSuccessMessageDismissal();
                    }
                })
                .catch(async (error) => {
                    const remainingSpinnerTime = Math.max(0, 3000 - (performance.now() - submissionStartedAt));
                    if (remainingSpinnerTime > 0) {
                        await new Promise((resolve) => window.setTimeout(resolve, remainingSpinnerTime));
                    }

                    console.error("Contact form submission failed:", error);
                    formMessage.textContent = error.message && !error.message.includes("Failed to fetch")
                        ? `${error.message} Please try again or email me directly.`
                        : "We couldn't confirm that your message was saved. Please try again or email me directly.";
                    formMessage.setAttribute("data-state", "error");
                })
                .finally(() => {
                    isSubmitting = false;
                    setSubmitting(false);
                });
        });
    }

    initializeVisitorAnalytics();
});

function initializeVisitorAnalytics() {
    const sessionTimeout = 30 * 60 * 1000;
    const sessionKey = `portfolio_visitor_tracked_${window.location.hostname}`;
    const uniqueVisitorKey = "portfolio_unique_tracked";
    let fallbackVisitorId = "";
    let trackedSections = new Set();

    function getDeviceType() {
        const userAgent = navigator.userAgent;
        if (/(tablet|ipad|playbook|silk)|(android(?!.*mobile))/i.test(userAgent)) return "tablet";
        if (/Mobile|Android|iP(hone|od)|IEMobile|BlackBerry|Kindle|Silk-Accelerated|(hpw|web)OS|Opera M(obi|ini)/i.test(userAgent)) return "mobile";
        return "desktop";
    }

    function getBrowserName() {
        const userAgent = navigator.userAgent;
        if (userAgent.includes("Edg")) return "Edge";
        if (userAgent.includes("OPR") || userAgent.includes("Opera")) return "Opera";
        if (userAgent.includes("Firefox")) return "Firefox";
        if (userAgent.includes("Chrome")) return "Chrome";
        if (userAgent.includes("Safari")) return "Safari";
        return "Other";
    }

    function newVisitorId() {
        return `vis_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
    }

    function getVisitorId() {
        try {
            let visitorId = localStorage.getItem("portfolio_visitor_id");
            if (!visitorId) {
                visitorId = newVisitorId();
                localStorage.setItem("portfolio_visitor_id", visitorId);
            }
            return visitorId;
        } catch (error) {
            if (!fallbackVisitorId) fallbackVisitorId = newVisitorId();
            console.warn("[Analytics] Browser storage is unavailable; using a temporary visitor ID.", error);
            return fallbackVisitorId;
        }
    }

    function shouldTrackVisit() {
        try {
            const now = Date.now();
            const lastTracked = Number(localStorage.getItem(sessionKey));
            if (!lastTracked || now - lastTracked > sessionTimeout) {
                localStorage.setItem(sessionKey, String(now));
                return true;
            }
            return false;
        } catch (error) {
            console.warn("[Analytics] Could not read visit-session storage.", error);
            return true;
        }
    }

    function safeReferrer() {
        if (!document.referrer) return "direct";
        try {
            return new URL(document.referrer).origin;
        } catch (error) {
            console.warn("[Analytics] Referrer could not be reduced to an origin.", error);
            return "other";
        }
    }

    function sendAnalytics(data) {
        const body = JSON.stringify(data);
        try {
            if (navigator.sendBeacon && navigator.sendBeacon(ANALYTICS_ENDPOINT, body)) return;
        } catch (error) {
            console.warn("[Analytics] Beacon delivery failed; trying fetch.", error);
        }

        fetch(ANALYTICS_ENDPOINT, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
            keepalive: true
        }).catch((error) => {
            console.warn("[Analytics] Event delivery failed.", error);
        });
    }

    window.trackPortfolioEvent = (action, details = {}) => {
        sendAnalytics({
            action,
            visitorId: getVisitorId(),
            page: window.location.pathname,
            ...details
        });
    };

    function trackPageView() {
        const isNewSession = shouldTrackVisit();
        sendAnalytics({
            action: "trackPageView",
            visitorId: getVisitorId(),
            page: window.location.pathname + window.location.hash,
            pageTitle: document.title,
            referrer: safeReferrer(),
            deviceType: getDeviceType(),
            browser: getBrowserName(),
            language: navigator.language,
            timestamp: new Date().toISOString(),
            isNewSession
        });
    }

    function trackUniqueVisitor() {
        try {
            if (localStorage.getItem(uniqueVisitorKey)) return;
            localStorage.setItem(uniqueVisitorKey, "true");
        } catch (error) {
            console.warn("[Analytics] Could not persist unique-visitor state.", error);
        }

        sendAnalytics({
            action: "trackUniqueVisitor",
            visitorId: getVisitorId(),
            deviceType: getDeviceType(),
            browser: getBrowserName(),
            language: navigator.language,
            timestamp: new Date().toISOString(),
            landingPage: window.location.pathname
        });
    }

    function trackTimeSpent() {
        const timeSpent = Math.round((Date.now() - pageEnterTime) / 1000);
        if (timeSpent < 3 || timeSpentSent) return;
        timeSpentSent = true;
        sendAnalytics({
            action: "trackTimeSpent",
            visitorId: getVisitorId(),
            page: window.location.pathname,
            timeSpentSeconds: timeSpent,
            timestamp: new Date().toISOString()
        });
    }

    function setupOutboundLinkTracking() {
        document.querySelectorAll('a[href^="http"]').forEach((link) => {
            if (link.hostname && link.hostname !== window.location.hostname) {
                link.addEventListener("click", () => {
                    sendAnalytics({
                        action: "trackOutbound",
                        visitorId: getVisitorId(),
                        url: link.href,
                        page: window.location.pathname
                    });
                });
            }
        });
    }

    function setupScrollTracking() {
        if (!("IntersectionObserver" in window)) return;
        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                const sectionId = entry.target.id;
                if (!entry.isIntersecting || !sectionId || trackedSections.has(sectionId)) return;
                trackedSections.add(sectionId);
                sendAnalytics({
                    action: "trackSectionView",
                    visitorId: getVisitorId(),
                    section: sectionId,
                    page: window.location.pathname
                });
            });
        }, { threshold: 0.3 });

        document.querySelectorAll("main section[id]").forEach((section) => observer.observe(section));
    }

    function setupCvClickTracking() {
        document.querySelectorAll('a[href$=".pdf" i]').forEach((link) => {
            if (!link.href.toLowerCase().includes("cv")) return;
            link.addEventListener("click", () => {
                sendAnalytics({
                    action: "trackCvClick",
                    visitorId: getVisitorId(),
                    page: window.location.pathname,
                    url: link.href
                });
            });
        });
    }

    const pageEnterTime = Date.now();
    let timeSpentSent = false;
    trackPageView();
    trackUniqueVisitor();
    setupOutboundLinkTracking();
    setupCvClickTracking();
    setupScrollTracking();
    window.addEventListener("beforeunload", trackTimeSpent);
    window.addEventListener("pagehide", trackTimeSpent);

    if ("serviceWorker" in navigator && window.isSecureContext) {
        navigator.serviceWorker.register("./sw.js")
            .catch((error) => console.error("Unable to register the portfolio service worker:", error));
    }
}
