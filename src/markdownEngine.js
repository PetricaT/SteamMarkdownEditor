/* Steam Markdown Engine

    Special classes:
    preview-header      - for header tags [h1], [h2], [h3]
    preview-spoiler     - for spoiler tags
    untrusted-domain    - for links not from steam

    Input: Steam-flavored markdown text
    Output: HTML text

    Tags:
    [h1], [h2], [h3]
    [b], [i], [u], [strike]
    [spoiler]
    [url=link]text[/url] / [url]link[/url]
    [code]
    [list], [olist], [*]
    [hr][/hr] / [hr]
    [noparse]
    youtube embeds
    steam store embeds
    steam workshop embeds
    [quote] / [quote=author]
    [table], [tr], [td], [th] (with noborder=1, equalcells=1)
*/

(function (root) {
    const TAG_REGEX =
        /\[(\/)?(h1|h2|h3|b|i|u|strike|spoiler|url|code|list|olist|\*|hr|noparse|quote|table|tr|td|th|previewyoutube)(?:=([^\]]*)|(\s+[^\]]+))?\]/gi;

    const BLOCK_TAGS = new Set([
        "h1",
        "h2",
        "h3",
        "hr",
        "list",
        "olist",
        "quote",
        "table",
        "code",
        "previewyoutube",
    ]);

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function normalizeSafeUrl(rawUrl) {
        const trimmed = String(rawUrl || "").trim();
        if (!trimmed) return null;

        // Block dangerous protocols explicitly.
        if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
            return null;
        }

        let candidate = trimmed;
        if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
            candidate = "http://" + candidate;
        }

        try {
            const parsed = new URL(candidate);
            if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
                return null;
            }
            return {
                href: parsed.href,
                hostname: parsed.hostname,
            };
        } catch (_err) {
            return null;
        }
    }

    function isTrustedSteamDomain(hostname) {
        const host = String(hostname || "").toLowerCase();
        return (
            host === "steampowered.com" ||
            host.endsWith(".steampowered.com") ||
            host === "steamcommunity.com" ||
            host.endsWith(".steamcommunity.com")
        );
    }

    function parseAutoEmbed(line) {
        const trimmed = line.trim();
        if (!trimmed || /\s/.test(trimmed)) return null;

        let parsed;
        try {
            parsed = new URL(trimmed);
        } catch (_err) {
            return null;
        }

        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            return null;
        }

        const host = parsed.hostname.toLowerCase();

        // YouTube embed
        let ytId = null;
        if (host === "youtu.be") {
            ytId = parsed.pathname.replace(/^\/+/, "").split("/")[0] || null;
        } else if (
            host === "youtube.com" ||
            host === "www.youtube.com" ||
            host === "m.youtube.com"
        ) {
            if (parsed.pathname === "/watch") {
                ytId = parsed.searchParams.get("v");
            } else if (parsed.pathname.startsWith("/shorts/")) {
                ytId = parsed.pathname.slice("/shorts/".length).split("/")[0] || null;
            } else if (parsed.pathname.startsWith("/embed/")) {
                ytId = parsed.pathname.slice("/embed/".length).split("/")[0] || null;
            }
        }

        if (ytId && /^[a-zA-Z0-9_-]{6,20}$/.test(ytId)) {
            return {
                type: "youtube",
                id: ytId,
                href: parsed.href,
                raw: trimmed,
            };
        }

        // Steam Store app embed
        if (host === "store.steampowered.com") {
            const appMatch = parsed.pathname.match(/^\/app\/(\d+)(?:\/([^/]+))?/);
            if (appMatch) {
                const appId = appMatch[1];
                const slug = appMatch[2]
                    ? decodeURIComponent(appMatch[2]).replace(/_/g, " ")
                    : `Steam App #${appId}`;
                return {
                    type: "steam-store",
                    id: appId,
                    title: slug,
                    href: parsed.href,
                    raw: trimmed,
                };
            }
        }

        // Steam Workshop / UGC embed
        if (host === "steamcommunity.com") {
            if (
                parsed.pathname.startsWith("/sharedfiles/filedetails") ||
                parsed.pathname.startsWith("/workshop/filedetails")
            ) {
                const itemId = parsed.searchParams.get("id");
                if (itemId && /^\d+$/.test(itemId)) {
                    return {
                        type: "steam-workshop",
                        id: itemId,
                        href: parsed.href,
                        raw: trimmed,
                    };
                }
            }
        }

        return null;
    }

    function renderAutoEmbed(embed) {
        if (embed.type === "youtube") {
            const safeSrc = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(embed.id)}`;
            return (
                `<div class="preview-embed preview-embed-youtube">` +
                `<iframe src="${safeSrc}" title="YouTube video" frameborder="0" ` +
                `allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" ` +
                `allowfullscreen loading="lazy"></iframe>` +
                `<a href="${escapeHtml(embed.href)}" class="preview-embed-link" target="_blank" rel="noopener noreferrer">${escapeHtml(embed.raw)}</a>` +
                `</div>`
            );
        }

        if (embed.type === "steam-store") {
            return (
                `<div class="preview-embed preview-embed-steam">` +
                `<div class="preview-embed-badge">STEAM STORE</div>` +
                `<a href="${escapeHtml(embed.href)}" class="preview-embed-title" target="_blank" rel="noopener noreferrer">${escapeHtml(embed.title)}</a>` +
                `<div class="preview-embed-url">${escapeHtml(embed.raw)}</div>` +
                `</div>`
            );
        }

        return (
            `<div class="preview-embed preview-embed-steam">` +
            `<div class="preview-embed-badge">STEAM WORKSHOP</div>` +
            `<a href="${escapeHtml(embed.href)}" class="preview-embed-title" target="_blank" rel="noopener noreferrer">Workshop Item #${escapeHtml(embed.id)}</a>` +
            `<div class="preview-embed-url">${escapeHtml(embed.raw)}</div>` +
            `</div>`
        );
    }

    function tokenize(input) {
        const tokens = [];
        let cursor = 0;
        TAG_REGEX.lastIndex = 0;
        let match;

        while ((match = TAG_REGEX.exec(input)) !== null) {
            const rawTag = match[0];
            const closing = Boolean(match[1]);
            const name = match[2].toLowerCase();
            const eqAttr = match[3];
            const spaceAttr = match[4];

            const allowsEqAttr =
                !closing && (name === "url" || name === "quote" || name === "previewyoutube");
            const allowsSpaceAttr = !closing && name === "table";

            if (
                (closing && name === "*") ||
                (eqAttr !== undefined && !allowsEqAttr) ||
                (spaceAttr !== undefined && !allowsSpaceAttr)
            ) {
                continue;
            }

            if (match.index > cursor) {
                tokens.push({
                    type: "text",
                    value: input.slice(cursor, match.index),
                    raw: input.slice(cursor, match.index),
                });
            }

            tokens.push({
                type: "tag",
                name,
                closing,
                attr: eqAttr !== undefined ? eqAttr : spaceAttr || "",
                raw: rawTag,
            });
            cursor = match.index + rawTag.length;
        }

        if (cursor < input.length) {
            const tail = input.slice(cursor);
            tokens.push({ type: "text", value: tail, raw: tail });
        }

        return tokens;
    }

    // Collapse [noparse]...[/noparse], [code]...[/code], and [hr][/hr] / [hr]
    function preprocessRawBlocks(rawTokens) {
        const out = [];
        let i = 0;

        while (i < rawTokens.length) {
            const tok = rawTokens[i];

            if (tok.type === "tag" && !tok.closing && (tok.name === "noparse" || tok.name === "code")) {
                const target = tok.name;
                let closeIdx = -1;
                for (let j = i + 1; j < rawTokens.length; j++) {
                    if (rawTokens[j].type === "tag" && rawTokens[j].closing && rawTokens[j].name === target) {
                        closeIdx = j;
                        break;
                    }
                }

                if (closeIdx !== -1) {
                    let innerRaw = "";
                    for (let k = i + 1; k < closeIdx; k++) {
                        innerRaw += rawTokens[k].raw;
                    }
                    out.push({ type: target, value: innerRaw });
                    i = closeIdx + 1;
                    continue;
                }

                // Unclosed [noparse] / [code] falls back to literal text
                out.push({ type: "text", value: tok.raw, raw: tok.raw });
                i++;
                continue;
            }

            if (tok.type === "tag" && tok.name === "hr") {
                if (tok.closing) {
                    out.push({ type: "text", value: tok.raw, raw: tok.raw });
                    i++;
                    continue;
                }
                out.push({ type: "hr" });
                // Steam formatting help documents [hr][/hr]
                if (
                    i + 1 < rawTokens.length &&
                    rawTokens[i + 1].type === "tag" &&
                    rawTokens[i + 1].closing &&
                    rawTokens[i + 1].name === "hr"
                ) {
                    i += 2;
                } else {
                    i += 1;
                }
                continue;
            }

            out.push(tok);
            i++;
        }

        return out;
    }

    // Single O(N) stack pass to pair matching opening and closing tags
    function pairTokens(tokens) {
        const pairClose = new Array(tokens.length).fill(-1);
        const isMatchedClose = new Array(tokens.length).fill(false);
        const stack = [];

        for (let i = 0; i < tokens.length; i++) {
            const tok = tokens[i];
            if (tok.type !== "tag") continue;

            if (tok.name === "*") {
                // List item marker is standalone inside lists
                continue;
            }

            if (!tok.closing) {
                stack.push({ name: tok.name, idx: i });
            } else {
                for (let s = stack.length - 1; s >= 0; s--) {
                    if (stack[s].name === tok.name) {
                        const openEntry = stack[s];
                        stack.length = s; // Discard unmatched intermediate openers
                        pairClose[openEntry.idx] = i;
                        isMatchedClose[i] = true;
                        break;
                    }
                }
            }
        }

        return { pairClose, isMatchedClose };
    }

    function renderTextSegment(text, allowEmbeds) {
        if (!text) return "";

        const lines = text.split("\n");
        const parts = [];

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const embed = allowEmbeds ? parseAutoEmbed(line) : null;
            if (embed) {
                parts.push(renderAutoEmbed(embed));
                // Do not add an extra <br> right after a block embed widget
            } else {
                parts.push(escapeHtml(line));
                if (i < lines.length - 1) {
                    parts.push("<br>");
                }
            }
        }

        return parts.join("");
    }

    function trimLeadingNewlineFromNextText(tokens, nextIdx, pairClose) {
        // Consume one newline token right after a block element so headings/lists/tables don't double-space
        if (nextIdx >= tokens.length) return null;
        const tok = tokens[nextIdx];
        if (tok.type === "text" && tok.value.startsWith("\n")) {
            return tok.value.slice(1);
        }
        return null;
    }

    function isBlockTokenAt(tokens, idx, end, pairClose) {
        if (idx >= end) return false;
        const tok = tokens[idx];
        if (tok.type === "code" || tok.type === "hr") return true;
        if (
            tok.type === "tag" &&
            !tok.closing &&
            BLOCK_TAGS.has(tok.name) &&
            pairClose[idx] !== -1 &&
            pairClose[idx] < end
        ) {
            return true;
        }
        return false;
    }

    function parseSteamMarkdown(input) {
        const source = String(input || "");
        if (!source) return "";

        const rawTokens = tokenize(source);
        const tokens = preprocessRawBlocks(rawTokens);
        const { pairClose, isMatchedClose } = pairTokens(tokens);

        function parseRange(start, end, options = {}) {
            const allowEmbeds = options.allowEmbeds !== false;
            let html = "";
            let i = start;
            let overrideNextText = null;

            while (i < end) {
                const tok = tokens[i];

                if (tok.type === "text") {
                    let val = overrideNextText !== null ? overrideNextText : tok.value;
                    overrideNextText = null;
                    if (/[^\n]\n$/.test(val) && isBlockTokenAt(tokens, i + 1, end, pairClose)) {
                        val = val.slice(0, -1);
                    }
                    html += renderTextSegment(val, allowEmbeds);
                    i++;
                    continue;
                }

                overrideNextText = null;

                if (tok.type === "noparse") {
                    html += renderTextSegment(tok.value, false);
                    i++;
                    continue;
                }

                if (tok.type === "code") {
                    html += `<pre class="preview-code-block"><code>${escapeHtml(tok.value)}</code></pre>`;
                    const trimmed = trimLeadingNewlineFromNextText(tokens, i + 1, pairClose);
                    if (trimmed !== null) overrideNextText = trimmed;
                    i++;
                    continue;
                }

                if (tok.type === "hr") {
                    html += "<hr>";
                    const trimmed = trimLeadingNewlineFromNextText(tokens, i + 1, pairClose);
                    if (trimmed !== null) overrideNextText = trimmed;
                    i++;
                    continue;
                }

                if (tok.type === "tag") {
                    if (tok.closing || tok.name === "*" || pairClose[i] === -1 || pairClose[i] >= end) {
                        // Unmatched tag or stray [*] outside list -> literal text
                        if (!isMatchedClose[i]) {
                            html += escapeHtml(tok.raw);
                        }
                        i++;
                        continue;
                    }

                    const closeIdx = pairClose[i];
                    const name = tok.name;

                    if (name === "b") {
                        html += `<b>${parseRange(i + 1, closeIdx, options)}</b>`;
                    } else if (name === "i") {
                        html += `<i>${parseRange(i + 1, closeIdx, options)}</i>`;
                    } else if (name === "u") {
                        html += `<u>${parseRange(i + 1, closeIdx, options)}</u>`;
                    } else if (name === "strike") {
                        html += `<s>${parseRange(i + 1, closeIdx, options)}</s>`;
                    } else if (name === "spoiler") {
                        html += `<span class="preview-spoiler"><span>${parseRange(i + 1, closeIdx, options)}</span></span>`;
                    } else if (name === "h1" || name === "h2" || name === "h3") {
                        html += `<${name} class="preview-header">${parseRange(i + 1, closeIdx, { allowEmbeds: false })}</${name}>`;
                    } else if (name === "url") {
                        html += renderUrlNode(tok, i + 1, closeIdx);
                    } else if (name === "quote") {
                        const inner = parseRange(i + 1, closeIdx, options);
                        const author = tok.attr.trim();
                        if (author) {
                            html += `<blockquote class="preview-quote"><div class="preview-quote-author">Originally posted by <b>${escapeHtml(author)}</b>:</div>${inner}</blockquote>`;
                        } else {
                            html += `<blockquote class="preview-quote">${inner}</blockquote>`;
                        }
                    } else if (name === "list" || name === "olist") {
                        html += renderListNode(name === "olist" ? "ol" : "ul", i + 1, closeIdx);
                    } else if (name === "table") {
                        html += renderTableNode(tok.attr, i + 1, closeIdx);
                    } else if (name === "previewyoutube") {
                        let rawId = tok.attr.split(";")[0].trim();
                        if (!rawId) {
                            rawId = tokens
                                .slice(i + 1, closeIdx)
                                .map((t) => t.raw)
                                .join("")
                                .trim();
                        }
                        if (/^[a-zA-Z0-9_-]{6,20}$/.test(rawId)) {
                            html += renderAutoEmbed({
                                type: "youtube",
                                id: rawId,
                                href: `https://www.youtube.com/watch?v=${rawId}`,
                                raw: `https://www.youtube.com/watch?v=${rawId}`,
                            });
                        } else {
                            html += escapeHtml(tok.raw) + parseRange(i + 1, closeIdx, options) + escapeHtml(tokens[closeIdx].raw);
                        }
                    } else {
                        // Structural child tags ([tr], [td], [th]) outside their parent render literally
                        html += escapeHtml(tok.raw) + parseRange(i + 1, closeIdx, options) + escapeHtml(tokens[closeIdx].raw);
                    }

                    if (BLOCK_TAGS.has(name)) {
                        const trimmed = trimLeadingNewlineFromNextText(tokens, closeIdx + 1, pairClose);
                        if (trimmed !== null) overrideNextText = trimmed;
                    }

                    i = closeIdx + 1;
                }
            }

            return html;
        }

        function renderUrlNode(openTok, start, closeIdx) {
            let rawTarget = openTok.attr.trim();
            let linkTextHtml;

            if (rawTarget) {
                linkTextHtml = parseRange(start, closeIdx, { allowEmbeds: false });
            } else {
                // [url]https://example.com[/url]
                let rawInner = "";
                for (let k = start; k < closeIdx; k++) {
                    rawInner += tokens[k].raw;
                }
                rawTarget = rawInner.trim();
                linkTextHtml = escapeHtml(rawTarget);
            }

            const safe = normalizeSafeUrl(rawTarget);
            if (!safe) {
                return escapeHtml(openTok.raw) + linkTextHtml + escapeHtml(tokens[closeIdx].raw);
            }

            const untrusted = isTrustedSteamDomain(safe.hostname)
                ? ""
                : `<div class="untrusted-domain">[${escapeHtml(safe.hostname)}]</div>`;

            return `<a href="${escapeHtml(safe.href)}" class="link-preview" target="_blank" rel="noopener noreferrer">${linkTextHtml}</a>${untrusted}`;
        }

        function renderListNode(tagName, start, end) {
            const items = [];
            let currentItemTokens = null;
            let k = start;

            while (k < end) {
                const tok = tokens[k];
                if (tok.type === "tag" && tok.name === "*" && !tok.closing) {
                    if (currentItemTokens !== null) {
                        items.push(currentItemTokens);
                    }
                    currentItemTokens = { start: k + 1, end: k + 1 };
                    k++;
                    continue;
                }

                // Skip over nested paired blocks so inner [*] belongs to inner lists
                if (tok.type === "tag" && !tok.closing && pairClose[k] !== -1 && pairClose[k] < end) {
                    const nextK = pairClose[k] + 1;
                    if (currentItemTokens !== null) {
                        currentItemTokens.end = nextK;
                    }
                    k = nextK;
                    continue;
                }

                if (currentItemTokens !== null) {
                    currentItemTokens.end = k + 1;
                }
                k++;
            }

            if (currentItemTokens !== null) {
                items.push(currentItemTokens);
            }

            if (items.length === 0) {
                const fallback = parseRange(start, end, { allowEmbeds: false }).trim();
                return `<${tagName}>${fallback}</${tagName}>`;
            }

            const renderedItems = items.map((item) => {
                let itemHtml = parseRange(item.start, item.end, { allowEmbeds: false });
                // Strip leading/trailing line breaks around [*] items
                itemHtml = itemHtml.replace(/^(?:<br>|\s)+/, "").replace(/(?:<br>|\s)+$/, "");
                return `<li>${itemHtml}</li>`;
            });

            return `<${tagName}>${renderedItems.join("")}</${tagName}>`;
        }

        function renderTableNode(attrStr, start, end) {
            const noborder = /\bnoborder\s*=\s*1\b/i.test(attrStr);
            const equalcells = /\bequalcells\s*=\s*1\b/i.test(attrStr);

            const classes = ["preview-table"];
            if (noborder) classes.push("preview-table-noborder");
            if (equalcells) classes.push("preview-table-equalcells");

            const rows = [];
            let k = start;
            while (k < end) {
                const tok = tokens[k];
                if (tok.type === "tag" && !tok.closing && tok.name === "tr" && pairClose[k] !== -1 && pairClose[k] < end) {
                    rows.push(renderTableRow(k + 1, pairClose[k]));
                    k = pairClose[k] + 1;
                } else {
                    k++;
                }
            }

            return `<table class="${classes.join(" ")}">${rows.join("")}</table>`;
        }

        function renderTableRow(start, end) {
            const cells = [];
            let k = start;
            while (k < end) {
                const tok = tokens[k];
                if (
                    tok.type === "tag" &&
                    !tok.closing &&
                    (tok.name === "th" || tok.name === "td") &&
                    pairClose[k] !== -1 &&
                    pairClose[k] < end
                ) {
                    const cellHtml = parseRange(k + 1, pairClose[k], { allowEmbeds: false })
                        .replace(/^(?:<br>|\s)+/, "")
                        .replace(/(?:<br>|\s)+$/, "");
                    cells.push(`<${tok.name}>${cellHtml}</${tok.name}>`);
                    k = pairClose[k] + 1;
                } else {
                    k++;
                }
            }
            return `<tr>${cells.join("")}</tr>`;
        }

        return parseRange(0, tokens.length, { allowEmbeds: true });
    }

    root.parseSteamMarkdown = parseSteamMarkdown;

    if (typeof module !== "undefined" && module.exports) {
        module.exports = {
            parseSteamMarkdown,
            normalizeSafeUrl,
            isTrustedSteamDomain,
            parseAutoEmbed,
        };
    }
})(typeof window !== "undefined" ? window : globalThis);
