const EditorTextArea = document.getElementById("editor");
const HighlightedTextArea = document.getElementById("highlighted-editor");
const LineNumbersEl = document.getElementById("line-numbers");
const PreviewContainer = document.getElementById("preview-container");
const WrapCheckbox = document.getElementById("wrap-text");
const CompactCheckbox = document.getElementById("compact-view");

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
}

function renderHighlightedEditor() {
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
