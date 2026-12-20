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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

    if (!supabaseUrl || !serviceRoleKey) {
      return json({ error: "Máy chủ thiếu cấu hình xác thực." }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return json({ error: "Thiếu phiên đăng nhập Admin." }, 401);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: callerData, error: callerErr } = await admin.auth.getUser(token);
    if (callerErr || !callerData?.user) {
      return json({ error: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn." }, 401);
    }

    let body: Record<string, unknown> = {};
    try {
      body = await req.json();
    } catch {
      return json({ error: "Dữ liệu gửi lên không hợp lệ." }, 400);
    }

    const playerId = String(body.player_id ?? "").trim();
    if (!UUID_RE.test(playerId)) {
      return json({ error: "Mã người chơi không hợp lệ." }, 400);
    }

    // Kiểm tra quyền Admin, chặn tự xoá / xoá Admin khác, lưu tombstone & dọn ghế phòng bắn cá
    const { data: prep, error: prepErr } = await admin.rpc("admin_prepare_delete_player", {
      p_player_id: playerId,
      p_admin_id: callerData.user.id,
    });

    if (prepErr) {
      const code = String(prepErr.code || "");
      const status = code === "42501" ? 403 : code === "P0002" ? 404 : 400;
      return json({ error: prepErr.message || "Không thể xoá tài khoản này." }, status);
    }

    // Xoá vĩnh viễn khỏi auth.users -> cascade xoá auth.sessions, auth.identities, public.players
    const { error: delErr } = await admin.auth.admin.deleteUser(playerId);
    if (delErr) {
      console.error("deleteUser err:", delErr);
      await admin.rpc("admin_rollback_deleted_player", { p_player_id: playerId });
      return json({ error: "Lỗi khi xoá tài khoản khỏi Auth: " + delErr.message }, 500);
    }

    return json({
      ok: true,
      deleted: prep,
    });
  } catch (err) {
    console.error("admin-delete-user unhandled:", err);
    return json({ error: "Lỗi máy chủ khi xoá tài khoản." }, 500);
  }
});
