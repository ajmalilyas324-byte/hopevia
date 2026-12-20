import { clientIp, handle, jsonWithSession, readJson } from "@/lib/server/http";
import { getMode, login, ApiError } from "@/lib/server/service";
import { validateAuthInput } from "@/lib/validation";

export async function POST(req: Request) {
  return handle(req, async () => {
    const parsed = validateAuthInput(await readJson(req), false);
    if ("errors" in parsed) throw new ApiError(400, parsed.errors.join(" "));
    const result = await login(parsed.value.email, parsed.value.password, clientIp(req));
    return jsonWithSession(
      { profile: result.profile, message: result.message, mode: getMode() },
      result.token, 200, result.refreshToken);
  });
}
