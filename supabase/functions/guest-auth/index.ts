import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function randomChars(len: number, alphabet = "abcdefghjkmnpqrstuvwxyz23456789") {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < len; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

async function sha256Hex(input: string) {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function getClientIp(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  const xri = req.headers.get("x-real-ip");
  if (xri) return xri.trim();
  return "unknown";
}

function sanitizeNickname(raw: unknown): string {
  const s = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  return Array.from(s).slice(0, 18).join("").trim();
}

function sanitizeUsername(raw: unknown): string {
  return String(raw ?? "").trim().toLowerCase();
}

const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";

    if (!supabaseUrl || !serviceRoleKey || !anonKey) {
      return json({ error: "Máy chủ thiếu cấu hình xác thực." }, 500);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const anon = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let body: Record<string, unknown> = {};
    try {
      body = await req.json();
    } catch {
      return json({ error: "Dữ liệu gửi lên không hợp lệ." }, 400);
    }

    const action = String(body.action || "register").trim().toLowerCase();

    if (action === "login") {
      const username = sanitizeUsername(body.username);
      const password = String(body.password ?? "");

      if (!username || !USERNAME_RE.test(username)) {
        return json({ error: "Tên tài khoản khách phải gồm 3-20 ký tự (chữ không dấu, số, dấu gạch dưới)." }, 400);
      }
      if (password.length < 6) {
        return json({ error: "Mật khẩu phải có ít nhất 6 ký tự." }, 400);
      }

      const { data: internalEmail, error: lookupErr } = await admin.rpc("internal_lookup_guest_auth_email", {
        p_username: username,
      });
      if (lookupErr) {
        console.error("lookup err:", lookupErr);
        return json({ error: "Không thể kiểm tra tài khoản lúc này." }, 500);
      }

      if (!internalEmail) {
        const { data: isDeleted } = await admin.rpc("is_identifier_deleted", {
          p_identifier: username,
        });
        if (isDeleted === true) {
          return json({
            deleted: true,
            error: "ACCOUNT_DELETED",
            message: "Tài khoản của bạn đã bị xoá vĩnh viễn.",
          }, 403);
        }
        return json({ error: "Sai tên tài khoản khách hoặc mật khẩu." }, 401);
      }

      const { data: authData, error: signInErr } = await anon.auth.signInWithPassword({
        email: String(internalEmail),
        password,
      });

      if (signInErr || !authData.session) {
        return json({ error: "Sai tên tài khoản khách hoặc mật khẩu." }, 401);
      }

      return json({
        ok: true,
        guest_username: username,
        session: authData.session,
        user: authData.user,
      });
    }

    if (action !== "register") {
      return json({ error: "Hành động không hợp lệ." }, 400);
    }

    // Chống spam tạo hàng loạt tài khoản khách
    const ipHash = await sha256Hex("guest_rl:" + getClientIp(req));
    const { data: allowed, error: rlErr } = await admin.rpc("internal_check_guest_rate_limit", {
      p_ip_hash: ipHash,
      p_per_ip_limit: 15,
      p_global_limit: 120,
    });
    if (rlErr) {
      console.error("rate limit err:", rlErr);
    } else if (allowed === false) {
      return json({ error: "Bạn tạo tài khoản khách quá nhanh. Vui lòng thử lại sau ít phút." }, 429);
    }

    const rawUsername = sanitizeUsername(body.username);
    const rawPassword = String(body.password ?? "");
    const hasCustomCredentials = rawUsername.length > 0 || rawPassword.length > 0;

    let finalUsername = "";
    let finalPassword = "";

    if (hasCustomCredentials) {
      if (!USERNAME_RE.test(rawUsername)) {
        return json({ error: "Tên tài khoản khách phải gồm 3-20 ký tự: chữ thường a-z, số 0-9 hoặc dấu gạch dưới (_)." }, 400);
      }
      if (rawPassword.length < 6 || rawPassword.length > 72) {
        return json({ error: "Mật khẩu phải từ 6 đến 72 ký tự." }, 400);
      }
      finalUsername = rawUsername;
      finalPassword = rawPassword;

      const { data: existingEmail } = await admin.rpc("internal_lookup_guest_auth_email", {
        p_username: finalUsername,
      });
      if (existingEmail) {
        return json({ error: "Tên tài khoản khách này đã có người dùng. Hãy chọn tên khác hoặc đăng nhập." }, 409);
      }
    } else {
      // Khách 1 chạm: sinh tự động tên tài khoản & mật khẩu ngẫu nhiên mạnh
      for (let i = 0; i < 6; i++) {
        const candidate = "khach_" + randomChars(6);
        const { data: existingEmail } = await admin.rpc("internal_lookup_guest_auth_email", {
          p_username: candidate,
        });
        if (!existingEmail) {
          finalUsername = candidate;
          break;
        }
      }
      if (!finalUsername) {
        finalUsername = "khach_" + randomChars(8);
      }
      finalPassword = "Gk!" + randomChars(24, "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$");
    }

    let finalNickname = sanitizeNickname(body.nickname);
    if (!finalNickname) {
      finalNickname = hasCustomCredentials
        ? finalUsername.slice(0, 18)
        : ("Khách_" + finalUsername.slice(-4).toUpperCase());
    }

    const internalEmail = `guest.${finalUsername}@guest.cyberarcade.app`;

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: internalEmail,
      password: finalPassword,
      email_confirm: true,
      app_metadata: {
        is_guest: true,
        guest_username: finalUsername,
      },
      user_metadata: {
        nickname: finalNickname,
        is_guest: true,
        guest_username: finalUsername,
      },
    });

    if (createErr || !created.user) {
      console.error("createUser err:", createErr);
      const msg = String(createErr?.message || "").toLowerCase();
      if (msg.includes("already") || msg.includes("exists")) {
        return json({ error: "Tên tài khoản khách này đã tồn tại. Vui lòng chọn tên khác." }, 409);
      }
      return json({ error: "Không thể tạo tài khoản khách lúc này: " + (createErr?.message || "Lỗi không xác định") }, 500);
    }

    // Đảm bảo hồ sơ public.players luôn lưu đúng cờ is_guest & guest_username và ẩn email nội bộ
    await admin
      .from("players")
      .update({
        is_guest: true,
        guest_username: finalUsername,
        email: null,
        nickname: finalNickname,
      })
      .eq("id", created.user.id);

    const { data: authData, error: signInErr } = await anon.auth.signInWithPassword({
      email: internalEmail,
      password: finalPassword,
    });

    if (signInErr || !authData.session) {
      console.error("guest signIn err:", signInErr);
      return json({ error: "Tài khoản khách đã tạo nhưng chưa đăng nhập được. Vui lòng thử lại." }, 500);
    }

    return json({
      ok: true,
      guest_username: finalUsername,
      nickname: finalNickname,
      is_quick_guest: !hasCustomCredentials,
      session: authData.session,
      user: authData.user,
    });
  } catch (err) {
    console.error("guest-auth unhandled:", err);
    return json({ error: "Lỗi máy chủ khi xử lý tài khoản khách." }, 500);
  }
});
