// Клієнтська частина блогу: список постів через REST API, лайки, перегляди, пошук на мапі.

function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function fmtDate(iso) {
    return iso ? new Date(iso).toLocaleDateString("uk-UA") : "";
}

async function getJSON(url, options) {
    const r = await fetch(url, options);
    const data = r.status === 204 ? null : await r.json();
    if (!r.ok) throw new Error(data && data.error ? data.error : r.statusText);
    return data;
}

// ---------------------------------------------------------------- головна: список постів
function initPostList() {
    const form = document.getElementById("filters");
    const params = new URLSearchParams(location.search);
    const state = {
        page: Number(params.get("page") || 1),
        tags: (params.get("tags") || "").split(",").filter(Boolean),
        mode: params.get("tag_mode") || "all",
    };
    ["q", "category", "sort"].forEach(k => { if (params.get(k)) form.elements[k].value = params.get(k); });
    document.querySelector(`input[name=mode][value=${state.mode}]`).checked = true;

    async function load() {
        const query = new URLSearchParams({ page: state.page, size: 8, tag_mode: state.mode });
        ["q", "category", "sort"].forEach(k => { if (form.elements[k].value) query.set(k, form.elements[k].value); });
        if (state.tags.length) query.set("tags", state.tags.join(","));
        history.replaceState(null, "", "?" + query);
        document.querySelectorAll(".tag[data-tag]").forEach(a => a.classList.toggle("on", state.tags.includes(a.dataset.tag)));
        document.getElementById("active-tags").innerHTML = state.tags.length
            ? "Теги (" + (state.mode === "all" ? "усі" : "будь-який") + "): " +
              state.tags.map(t => `<span class="tag on">#${esc(t)}</span>`).join(" ") + ' <a href="#" id="clear-tags">скинути</a>'
            : "";
        const clear = document.getElementById("clear-tags");
        if (clear) clear.onclick = e => { e.preventDefault(); state.tags = []; state.page = 1; load(); };

        const data = await getJSON("/api/posts?" + query);
        document.getElementById("summary").textContent = `Знайдено постів: ${data.total} · сторінка ${data.page} з ${data.pages}`;
        document.getElementById("posts").innerHTML = data.items.map(p => `
            <article class="card">
                <div class="muted small">${esc(p.category.name)} · ${fmtDate(p.published_at)} · ${esc(p.author.full_name)}
                    ${p.location ? " · 📍 " + esc(p.location.place) : ""}</div>
                <h2><a href="/post/${p.slug}">${esc(p.title)}</a></h2>
                <p>${esc(p.excerpt)}</p>
                <div class="small">${p.tags.map(t => `<span class="tag">#${esc(t)}</span>`).join(" ")}
                    <span class="muted">👁 ${p.statistics.views} · 👍 ${p.statistics.likes} · 💬 ${p.statistics.comments_count}</span></div>
            </article>`).join("") || '<p class="muted">Нічого не знайдено.</p>';
        const pager = document.getElementById("pager");
        pager.innerHTML = "";
        for (let i = 1; i <= data.pages; i++) {
            const b = document.createElement("button");
            b.textContent = i;
            b.className = i === data.page ? "on" : "";
            b.onclick = () => { state.page = i; load(); window.scrollTo(0, 0); };
            pager.appendChild(b);
        }
    }

    form.onsubmit = e => { e.preventDefault(); state.page = 1; load(); };
    form.elements.category.onchange = form.elements.sort.onchange = () => { state.page = 1; load(); };
    document.querySelectorAll(".tag[data-tag]").forEach(a => a.onclick = e => {
        e.preventDefault();
        const t = a.dataset.tag;
        state.tags = state.tags.includes(t) ? state.tags.filter(x => x !== t) : state.tags.concat(t);
        state.page = 1; load();
    });
    document.querySelectorAll("input[name=mode]").forEach(r => r.onchange = () => { state.mode = r.value; state.page = 1; load(); });
    document.querySelectorAll("a[data-category]").forEach(a => a.onclick = e => {
        e.preventDefault(); form.elements.category.value = a.dataset.category; state.page = 1; load();
    });
    load();
}

// ---------------------------------------------------------------- сторінка посту
function initPost(postId) {
    // перегляд зараховується один раз за сесію браузера
    const key = "viewed:" + postId;
    if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, "1");
        getJSON(`/api/posts/${postId}/view`, { method: "POST" }).then(() => {
            const v = document.getElementById("views");
            v.textContent = Number(v.textContent) + 1;
        });
    }
    document.querySelectorAll("button.react").forEach(b => b.onclick = async () => {
        try {
            const s = await getJSON(`/api/posts/${postId}/reactions`, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ type: b.dataset.type }),
            });
            document.querySelector("#like span").textContent = s.likes;
            document.querySelector("#dislike span").textContent = s.dislikes;
            document.querySelectorAll("button.react").forEach(x => x.classList.toggle("on", x === b));
        } catch (err) {
            alert(err.message);
        }
    });
}

// ---------------------------------------------------------------- мапа: пошук за координатами
function initMap() {
    const form = document.getElementById("geo");
    async function search() {
        const q = new URLSearchParams(new FormData(form));
        const items = await getJSON("/api/posts/near?" + q);
        document.getElementById("geo-result").innerHTML = items.length ? `
            <table><tr><th>Відстань</th><th>Пост</th><th>Місце</th><th>Координати</th></tr>
            ${items.map(p => `<tr><td>${p.distance} м</td><td><a href="/post/${p.slug}">${esc(p.title)}</a></td>
                <td>${esc(p.location.place)}</td><td class="small">${p.location.coordinates[1].toFixed(4)}, ${p.location.coordinates[0].toFixed(4)}</td></tr>`).join("")}
            </table>` : '<p class="muted">У цьому радіусі постів немає — збільште радіус.</p>';
    }
    document.querySelectorAll(".presets button").forEach(b => b.onclick = () => {
        form.elements.lat.value = b.dataset.lat; form.elements.lng.value = b.dataset.lng; search();
    });
    form.onsubmit = e => { e.preventDefault(); search(); };
    search();
}
