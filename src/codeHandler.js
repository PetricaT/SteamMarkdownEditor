const EditorTextArea = document.getElementById("editor");
const HighlightedTextArea = document.getElementById("highlighted-editor");
const LineNumbersEl = document.getElementById("line-numbers");
const PreviewContainer = document.getElementById("preview-container");
const WrapCheckbox = document.getElementById("wrap-text");
const CompactCheckbox = document.getElementById("compact-view");
const EditorTooltip = document.getElementById("editor-tooltip");

const EDITOR_PADDING_BOTTOM = 8;

// Restore persisted state
EditorTextArea.value = loadValue("editor");

const savedWrap = localStorage.getItem("editor-wrap");
WrapCheckbox.checked = savedWrap === null ? true : savedWrap === "true";

// Saving and loading functions
function saveValue(e) {
    var id = e.id;
    var value = e.value;
    localStorage.setItem(id, value);
    updatePreview("editor-change");
}

function loadValue(v) {
    if (!localStorage.getItem(v)) {
        return "";
    }
    return localStorage.getItem(v);
}

function applyWrapMode() {
    const wrapEnabled = WrapCheckbox.checked;
    EditorTextArea.wrap = wrapEnabled ? "soft" : "off";
    EditorTextArea.classList.toggle("no-wrap", !wrapEnabled);
    HighlightedTextArea.classList.toggle("no-wrap", !wrapEnabled);
}

function syncEditorScroll() {
    HighlightedTextArea.scrollTop = EditorTextArea.scrollTop;
    HighlightedTextArea.scrollLeft = EditorTextArea.scrollLeft;
    LineNumbersEl.scrollTop = EditorTextArea.scrollTop;
    hideEditorTooltip();
}

function hideEditorTooltip() {
    if (!EditorTooltip) return;
    EditorTooltip.hidden = true;
}

function findDiagnosticAtPoint(clientX, clientY) {
    const diagNodes = HighlightedTextArea.querySelectorAll("[data-diag]");
    for (let i = 0; i < diagNodes.length; i++) {
        const node = diagNodes[i];
        const rects = node.getClientRects();
        for (let r = 0; r < rects.length; r++) {
            const rect = rects[r];
            if (
                clientX >= rect.left - 1 &&
                clientX <= rect.right + 1 &&
                clientY >= rect.top - 1 &&
                clientY <= rect.bottom + 3
            ) {
                return {
                    message: node.getAttribute("data-diag"),
                    severity: node.getAttribute("data-severity") || "warning",
                    rect,
                };
            }
        }
    }
    return null;
}

function handleEditorHover(event) {
    if (!EditorTooltip || typeof HighlightedTextArea.querySelectorAll !== "function") return;
    const hit = findDiagnosticAtPoint(event.clientX, event.clientY);
    if (!hit) {
        hideEditorTooltip();
        return;
    }

    const badgeText = hit.severity === "error" ? "Error:" : "Warning:";
    EditorTooltip.setAttribute("data-severity", hit.severity);
    EditorTooltip.innerHTML = "";
    const badgeEl = document.createElement("span");
    badgeEl.className = "tooltip-badge";
    badgeEl.textContent = badgeText;
    const msgEl = document.createElement("span");
    msgEl.textContent = hit.message;
    EditorTooltip.appendChild(badgeEl);
    EditorTooltip.appendChild(msgEl);
    EditorTooltip.hidden = false;

    const margin = 8;
    const tipRect = EditorTooltip.getBoundingClientRect();
    let left = hit.rect.left;
    if (left + tipRect.width > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - tipRect.width - margin);
    }
    let top = hit.rect.top - tipRect.height - 6;
    if (top < margin) {
        top = hit.rect.bottom + 6;
    }
    EditorTooltip.style.left = left + "px";
    EditorTooltip.style.top = top + "px";
}

function renderHighlightedEditor() {
    hideEditorTooltip();
    if (typeof highlightSteamMarkdown === "function") {
        HighlightedTextArea.innerHTML = highlightSteamMarkdown(EditorTextArea.value);
    } else {
        HighlightedTextArea.textContent = EditorTextArea.value;
    }
    updateLineNumbers();
}

// Editor settings and updates
function updatePreview(operation) {
    switch (operation) {
        case "compact-view":
            if (CompactCheckbox.checked) {
                PreviewContainer.style.maxWidth = "423px";
            } else {
                PreviewContainer.style.maxWidth = "638px";
            }
            break;
        case "wrap-text":
            localStorage.setItem("editor-wrap", String(WrapCheckbox.checked));
            applyWrapMode();
            updateLineNumbers();
            break;
        case "editor-change":
            renderHighlightedEditor();
            parseMarkdown();
            break;
        default:
            break;
    }
}

function parseMarkdown() {
    var text = EditorTextArea.value;
    var parsed = typeof parseSteamMarkdown === "function" ? parseSteamMarkdown(text) : text;
    PreviewContainer.innerHTML = "<br><br>" + parsed;
}

function updateLineNumbers() {
    const clientW = EditorTextArea.clientWidth;
    const clientH = EditorTextArea.clientHeight;
    const scrollbarH = Math.max(0, EditorTextArea.offsetHeight - clientH);

    // Match mirror viewport dimensions exactly to textarea's inner drawable box
    if (clientW > 0) {
        HighlightedTextArea.style.width = clientW + "px";
    }
    if (clientH > 0) {
        HighlightedTextArea.style.height = clientH + "px";
    }
    LineNumbersEl.style.paddingBottom = EDITOR_PADDING_BOTTOM + scrollbarH + "px";

    const lineEls = HighlightedTextArea.children;
    const heights = new Array(lineEls.length);
    for (let i = 0; i < lineEls.length; i++) {
        heights[i] = lineEls[i].getBoundingClientRect().height;
    }

    let lineNumbersHTML = "";
    for (let i = 0; i < heights.length; i++) {
        const h = heights[i] > 0 ? heights[i] : 19;
        lineNumbersHTML += `<span style="height:${h}px">${i + 1}</span>`;
    }
    LineNumbersEl.innerHTML = lineNumbersHTML;

    // If widening the gutter (e.g. crossing 100/1000 lines) narrowed the textarea, re-measure once
    if (EditorTextArea.clientWidth !== clientW && EditorTextArea.clientWidth > 0) {
        HighlightedTextArea.style.width = EditorTextArea.clientWidth + "px";
        const adjustedEls = HighlightedTextArea.children;
        let adjustedHTML = "";
        for (let i = 0; i < adjustedEls.length; i++) {
            const h = adjustedEls[i].getBoundingClientRect().height || 19;
            adjustedHTML += `<span style="height:${h}px">${i + 1}</span>`;
        }
        LineNumbersEl.innerHTML = adjustedHTML;
    }

    syncEditorScroll();
}

// Keep mirror and line numbers synced on scroll and resize
EditorTextArea.addEventListener("scroll", syncEditorScroll, { passive: true });
EditorTextArea.addEventListener("mousemove", handleEditorHover, { passive: true });
EditorTextArea.addEventListener("mouseleave", hideEditorTooltip, { passive: true });
LineNumbersEl.addEventListener(
    "wheel",
    function (event) {
        EditorTextArea.scrollTop += event.deltaY;
    },
    { passive: true }
);

if (typeof ResizeObserver !== "undefined") {
    let resizeRaf = null;
    const editorResizeObserver = new ResizeObserver(function () {
        if (resizeRaf !== null) {
            cancelAnimationFrame(resizeRaf);
        }
        resizeRaf = requestAnimationFrame(function () {
            resizeRaf = null;
            updateLineNumbers();
        });
    });
    editorResizeObserver.observe(EditorTextArea);
} else {
    window.addEventListener("resize", updateLineNumbers);
}

// Re-measure after fonts finish loading so metrics stay exact
if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(updateLineNumbers);
}

applyWrapMode();
updatePreview("editor-change");
