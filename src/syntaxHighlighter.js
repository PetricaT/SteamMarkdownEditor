/* Steam BBCode Syntax Highlighter & Diagnostics */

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
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function renderTagInner(isClosing, tagNameLower, rawTag, sep, attrVal, tableAttrs) {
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

    function scanLineItems(line, lineIdx) {
        const items = [];
        let cursor = 0;

        while (cursor < line.length) {
            const openBracket = line.indexOf("[", cursor);
            if (openBracket === -1) {
                items.push({ type: "text", lineIdx, start: cursor, end: line.length, raw: line.slice(cursor) });
                break;
            }

            if (openBracket > cursor) {
                items.push({
                    type: "text",
                    lineIdx,
                    start: cursor,
                    end: openBracket,
                    raw: line.slice(cursor, openBracket),
                });
            }

            // Try matching a recognized BBCode tag starting right at openBracket
            TAG_REGEX.lastIndex = openBracket;
            const match = TAG_REGEX.exec(line);
            if (match && match.index === openBracket) {
                const rawTag = match[0];
                const isClosing = Boolean(match[1]);
                const tagName = match[2].toLowerCase();
                const sep = match[3];
                const attrVal = match[4];
                const tableAttrs = match[5];

                const allowsEqAttr =
                    !isClosing &&
                    (tagName === "url" || tagName === "quote" || tagName === "previewyoutube");
                const allowsSpaceAttr = !isClosing && tagName === "table";

                const validForm =
                    !(isClosing && tagName === "*") &&
                    !(sep && !allowsEqAttr) &&
                    !(tableAttrs && !allowsSpaceAttr);

                if (validForm) {
                    items.push({
                        type: "tag",
                        lineIdx,
                        start: openBracket,
                        end: openBracket + rawTag.length,
                        raw: rawTag,
                        closing: isClosing,
                        name: tagName,
                        sep: sep || "",
                        attrVal: attrVal || "",
                        tableAttrs: tableAttrs || "",
                        diag: null,
                        inCodeContent: false,
                    });
                    cursor = openBracket + rawTag.length;
                    continue;
                }
            }

            // Check if this '[' has a matching ']' before the next '[' or end of line
            const nextOpen = line.indexOf("[", openBracket + 1);
            const closeBracket = line.indexOf("]", openBracket + 1);
            const hasCloseBeforeNextOpen =
                closeBracket !== -1 && (nextOpen === -1 || closeBracket < nextOpen);

            if (hasCloseBeforeNextOpen) {
                // Unknown bracketed text like [WIP] or [1] -> plain text
                items.push({
                    type: "text",
                    lineIdx,
                    start: openBracket,
                    end: closeBracket + 1,
                    raw: line.slice(openBracket, closeBracket + 1),
                });
                cursor = closeBracket + 1;
            } else {
                // Unclosed '[' bracket (e.g. "[unclosed" or "[b") -> red squiggly error
                const rawSliceEnd = nextOpen === -1 ? line.length : nextOpen;
                let trimmedEnd = rawSliceEnd;
                while (trimmedEnd > openBracket + 1 && /\s/.test(line[trimmedEnd - 1])) {
                    trimmedEnd--;
                }
                const rawToken = line.slice(openBracket, trimmedEnd);
                items.push({
                    type: "unclosed-bracket",
                    lineIdx,
                    start: openBracket,
                    end: trimmedEnd,
                    raw: rawToken,
                    diag: {
                        severity: "error",
                        message: `Malformed tag "${rawToken}": missing closing "]"`,
                    },
                });
                cursor = trimmedEnd;
            }
        }

        return items;
    }

    function analyzeDiagnostics(flatTokens) {
        // 1. Handle [code]...[/code] and [noparse]...[/noparse] raw spans
        const activeIndices = [];
        let i = 0;

        while (i < flatTokens.length) {
            const tok = flatTokens[i];
            if (tok.type === "tag" && !tok.closing && (tok.name === "code" || tok.name === "noparse")) {
                let closeIdx = -1;
                for (let j = i + 1; j < flatTokens.length; j++) {
                    if (
                        flatTokens[j].type === "tag" &&
                        flatTokens[j].closing &&
                        flatTokens[j].name === tok.name
                    ) {
                        closeIdx = j;
                        break;
                    }
                }

                if (closeIdx !== -1) {
                    // Valid closed [code]/[noparse] block: suppress tag & bracket errors inside
                    for (let k = i + 1; k < closeIdx; k++) {
                        flatTokens[k].suppressed = true;
                        if (tok.name === "code") {
                            flatTokens[k].inCodeContent = true;
                        }
                    }
                    i = closeIdx + 1;
                    continue;
                }

                // Unclosed [code] / [noparse]
                tok.diag = {
                    severity: "warning",
                    message: `Unclosed tag [${tok.name}]: missing [/${tok.name}]`,
                };
                i++;
                continue;
            }

            if (tok.type === "tag") {
                activeIndices.push(i);
            }
            i++;
        }

        // 2. Pair remaining BBCode tags using O(N) stack pass
        const stack = [];

        for (let a = 0; a < activeIndices.length; a++) {
            const idx = activeIndices[a];
            const tok = flatTokens[idx];

            if (tok.name === "hr") {
                if (tok.closing) {
                    const prev = a > 0 ? flatTokens[activeIndices[a - 1]] : null;
                    const followsOpenHr = prev && prev.name === "hr" && !prev.closing;
                    if (!followsOpenHr) {
                        tok.diag = {
                            severity: "warning",
                            message: "Unmatched closing tag [/hr]: missing [hr]",
                        };
                    }
                }
                continue;
            }

            if (tok.name === "*") {
                const insideList = stack.some((s) => s.name === "list" || s.name === "olist");
                if (!insideList) {
                    tok.diag = {
                        severity: "warning",
                        message: "List item [*] must be inside [list] or [olist]",
                    };
                }
                continue;
            }

            if (!tok.closing) {
                if (tok.name === "tr" && !stack.some((s) => s.name === "table")) {
                    tok.diag = {
                        severity: "warning",
                        message: "Table row [tr] must be inside [table]",
                    };
                } else if (
                    (tok.name === "th" || tok.name === "td") &&
                    !stack.some((s) => s.name === "tr")
                ) {
                    tok.diag = {
                        severity: "warning",
                        message: `Table cell [${tok.name}] must be inside [tr]`,
                    };
                }
                stack.push({ name: tok.name, idx });
            } else {
                let found = -1;
                for (let s = stack.length - 1; s >= 0; s--) {
                    if (stack[s].name === tok.name) {
                        found = s;
                        break;
                    }
                }

                if (found !== -1) {
                    // Any tags left open between `found` and top of stack are unclosed
                    for (let u = found + 1; u < stack.length; u++) {
                        const unclosedTok = flatTokens[stack[u].idx];
                        if (!unclosedTok.diag) {
                            unclosedTok.diag = {
                                severity: "warning",
                                message: `Unclosed tag [${unclosedTok.name}]: missing [/${unclosedTok.name}]`,
                            };
                        }
                    }
                    stack.length = found;
                } else {
                    tok.diag = {
                        severity: "warning",
                        message: `Unmatched closing tag [/${tok.name}]: missing [${tok.name}]`,
                    };
                }
            }
        }

        // Everything remaining on stack at EOF is unclosed
        for (let s = 0; s < stack.length; s++) {
            const unclosedTok = flatTokens[stack[s].idx];
            if (!unclosedTok.diag) {
                unclosedTok.diag = {
                    severity: "warning",
                    message: `Unclosed tag [${unclosedTok.name}]: missing [/${unclosedTok.name}]`,
                };
            }
        }
    }

    function highlightSteamMarkdown(text) {
        const lines = String(text ?? "").split("\n");
        const lineTokenBuckets = new Array(lines.length);
        const flatTokens = [];

        for (let i = 0; i < lines.length; i++) {
            const lineTokens = scanLineItems(lines[i], i);
            lineTokenBuckets[i] = lineTokens;
            for (let j = 0; j < lineTokens.length; j++) {
                flatTokens.push(lineTokens[j]);
            }
        }

        analyzeDiagnostics(flatTokens);

        const renderedLines = new Array(lines.length);
        for (let i = 0; i < lines.length; i++) {
            const lineTokens = lineTokenBuckets[i];
            let html = "";
            let codeBuf = "";

            const flushCodeBuf = () => {
                if (codeBuf) {
                    html += `<span class="tok-code-content">${escapeHtml(codeBuf)}</span>`;
                    codeBuf = "";
                }
            };

            for (let j = 0; j < lineTokens.length; j++) {
                const tok = lineTokens[j];
                if (tok.suppressed) {
                    if (tok.inCodeContent) {
                        codeBuf += tok.raw;
                    } else {
                        flushCodeBuf();
                        html += escapeHtml(tok.raw);
                    }
                    continue;
                }

                flushCodeBuf();

                if (tok.type === "text") {
                    html += escapeHtml(tok.raw);
                } else if (tok.type === "unclosed-bracket") {
                    html += `<span class="diag-error" data-diag="${escapeHtml(tok.diag.message)}" data-severity="error">${escapeHtml(tok.raw)}</span>`;
                } else if (tok.type === "tag") {
                    const inner = renderTagInner(
                        tok.closing,
                        tok.name,
                        tok.raw,
                        tok.sep,
                        tok.attrVal,
                        tok.tableAttrs
                    );
                    if (tok.diag) {
                        html += `<span class="diag-${tok.diag.severity}" data-diag="${escapeHtml(tok.diag.message)}" data-severity="${tok.diag.severity}">${inner}</span>`;
                    } else {
                        html += inner;
                    }
                }
            }

            flushCodeBuf();
            renderedLines[i] = `<div class="editor-line">${html}</div>`;
        }

        return renderedLines.join("");
    }

    root.highlightSteamMarkdown = highlightSteamMarkdown;

    if (typeof module !== "undefined" && module.exports) {
        module.exports = { highlightSteamMarkdown, escapeHtml };
    }
})(typeof window !== "undefined" ? window : globalThis);
