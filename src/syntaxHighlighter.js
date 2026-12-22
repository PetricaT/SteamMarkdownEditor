/* Steam BBCode Syntax Highlighter */

(function (root) {
    const TAG_CLASS_MAP = {
        h1: "tok-header",
        h2: "tok-header",
        h3: "tok-header",
        b: "tok-format",
        i: "tok-format",
        u: "tok-format",
        strike: "tok-format",
        spoiler: "tok-spoiler",
        url: "tok-link",
        img: "tok-link",
        previewyoutube: "tok-link",
        list: "tok-list",
        olist: "tok-list",
        "*": "tok-list",
        hr: "tok-list",
        quote: "tok-quote",
        table: "tok-table",
        tr: "tok-table",
        th: "tok-table",
        td: "tok-table",
        code: "tok-code",
        noparse: "tok-code",
    };

    // Matches recognized Steam BBCode tags with optional attributes on opening tags.
    const TAG_REGEX =
        /\[(\/)?(h1|h2|h3|b|i|u|strike|spoiler|url|code|list|olist|\*|hr|noparse|quote|table|tr|td|th|img|previewyoutube)(?:(=)([^\]]*)|(\s+[^\]]+))?\]/gi;

    function escapeHtml(str) {
        return str
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function renderTagToken(isClosing, tagNameLower, rawTag, sep, attrVal, tableAttrs) {
        const cls = TAG_CLASS_MAP[tagNameLower] || "tok-format";
        if (isClosing || (!attrVal && !sep && !tableAttrs)) {
            return `<span class="${cls}">${escapeHtml(rawTag)}</span>`;
        }

        if (tableAttrs) {
            return (
                `<span class="${cls}">[${escapeHtml(rawTag.slice(1, 1 + tagNameLower.length))}</span>` +
                `<span class="tok-attr">${escapeHtml(tableAttrs)}</span>` +
                `<span class="${cls}">]</span>`
            );
        }

        const openName = rawTag.slice(1, 1 + tagNameLower.length);
        return (
            `<span class="${cls}">[${escapeHtml(openName)}</span>` +
            `<span class="tok-punct">${escapeHtml(sep || "")}</span>` +
            `<span class="tok-attr">${escapeHtml(attrVal || "")}</span>` +
            `<span class="${cls}">]</span>`
        );
    }

    function highlightSteamMarkdown(text) {
        const lines = String(text ?? "").split("\n");
        let blockMode = null; // null | "code" | "noparse"
        const renderedLines = [];

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            let html = "";
            let cursor = 0;

            TAG_REGEX.lastIndex = 0;
            let match;

            while ((match = TAG_REGEX.exec(line)) !== null) {
                const rawTag = match[0];
                const isClosing = Boolean(match[1]);
                const tagName = match[2].toLowerCase();
                const sep = match[3];
                const attrVal = match[4];
                const tableAttrs = match[5];

                // Reject invalid forms like [/url=foo] or [b=foo] or [/*]
                const allowsEqAttr =
                    !isClosing &&
                    (tagName === "url" || tagName === "quote" || tagName === "previewyoutube");
                const allowsSpaceAttr = !isClosing && tagName === "table";

                if (
                    (isClosing && tagName === "*") ||
                    (sep && !allowsEqAttr) ||
                    (tableAttrs && !allowsSpaceAttr)
                ) {
                    continue;
                }

                if (blockMode === "code") {
                    if (isClosing && tagName === "code") {
                        if (match.index > cursor) {
                            html += `<span class="tok-code-content">${escapeHtml(
                                line.slice(cursor, match.index)
                            )}</span>`;
                        }
                        html += renderTagToken(true, "code", rawTag);
                        cursor = match.index + rawTag.length;
                        blockMode = null;
                    }
                    continue;
                }

                if (blockMode === "noparse") {
                    if (isClosing && tagName === "noparse") {
                        if (match.index > cursor) {
                            html += escapeHtml(line.slice(cursor, match.index));
                        }
                        html += renderTagToken(true, "noparse", rawTag);
                        cursor = match.index + rawTag.length;
                        blockMode = null;
                    }
                    continue;
                }

                if (match.index > cursor) {
                    html += escapeHtml(line.slice(cursor, match.index));
                }

                html += renderTagToken(isClosing, tagName, rawTag, sep, attrVal, tableAttrs);
                cursor = match.index + rawTag.length;

                if (!isClosing && (tagName === "code" || tagName === "noparse")) {
                    blockMode = tagName;
                }
            }

            if (cursor < line.length) {
                const rest = escapeHtml(line.slice(cursor));
                html +=
                    blockMode === "code"
                        ? `<span class="tok-code-content">${rest}</span>`
                        : rest;
            }

            renderedLines.push(`<div class="editor-line">${html}</div>`);
        }

        return renderedLines.join("");
    }

    root.highlightSteamMarkdown = highlightSteamMarkdown;

    if (typeof module !== "undefined" && module.exports) {
        module.exports = { highlightSteamMarkdown, escapeHtml };
    }
})(typeof window !== "undefined" ? window : globalThis);
