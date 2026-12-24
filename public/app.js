const Vault = {
  initTheme() {
    const saved = localStorage.getItem("signvaulttheme") || "light";
    document.documentElement.setAttribute("data-theme", saved);
    const btn = document.getElementById("themebutton");
    if (btn) {
      btn.textContent = saved === "dark" ? "Light" : "Dark";
      btn.addEventListener("click", () => {
        const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        localStorage.setItem("signvaulttheme", next);
        btn.textContent = next === "dark" ? "Light" : "Dark";
      });
    }
  },
  transitionTo(url) {
    document.body.classList.add("leaving");
    setTimeout(() => { location.href = url; }, 200);
  },
  toast(msg) {
    let stack = document.getElementById("notices");
    if (!stack) {
      stack = document.createElement("div"); stack.id = "notices"; stack.className = "notices"; document.body.appendChild(stack);
    }
    const el = document.createElement("div"); el.className = "notice"; el.textContent = msg;
    stack.appendChild(el); setTimeout(() => el.remove(), 2600);
  },
  burstPatakha() {
    const canvas = document.createElement("canvas");
    canvas.className = "celebrate-canvas";
    canvas.width = window.innerWidth; canvas.height = window.innerHeight;
    document.body.appendChild(canvas);
    const ctx = canvas.getContext("2d");
    const colors = ["#d95d7b", "#18345c", "#f59e0b", "#10b981", "#6366f1", "#ff8fb1"];
    const particles = [];
    const bursts = [
      { x: canvas.width * 0.28, y: canvas.height * 0.36 },
      { x: canvas.width * 0.72, y: canvas.height * 0.34 },
      { x: canvas.width * 0.5, y: canvas.height * 0.26 }
    ];
    for (const b of bursts) {
      for (let i = 0; i < 42; i++) {
        const ang = (Math.PI * 2 * i) / 42 + Math.random() * 0.25;
        const spd = 2.5 + Math.random() * 6.5;
        particles.push({
          x: b.x, y: b.y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 2,
          size: 4 + Math.random() * 5, color: colors[i % colors.length], life: 1, decay: 0.014 + Math.random() * 0.012
        });
      }
    }
    let frame = 0;
    function tick() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles) {
        if (p.life <= 0) continue;
        p.x += p.vx; p.y += p.vy; p.vy += 0.14; p.vx *= 0.985; p.life -= p.decay;
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x, p.y, p.size, p.size * 0.7);
      }
      frame++;
      if (frame < 120) requestAnimationFrame(tick); else canvas.remove();
    }
    tick();
  },
  async me() {
    const r = await fetch("/api/auth/me");
    if (!r.ok) return null;
    return (await r.json()).user;
  },
  async mountSession(required, redirectNext) {
    const user = await this.me();
    const slot = document.getElementById("sessionslot");
    if (user && slot) {
      slot.innerHTML = `<span class="mono">${user.email}</span><button class="btn ghost" id="logoutbtn" type="button">Logout</button>`;
      document.getElementById("logoutbtn").addEventListener("click", async () => {
        await fetch("/api/auth/logout", { method: "POST" });
        this.transitionTo("/index.html");
      });
    } else if (required) {
      const next = redirectNext || location.pathname + location.search;
      this.transitionTo(`/index.html?next=${encodeURIComponent(next)}`);
    }
    return user;
  }
};
Vault.initTheme();
