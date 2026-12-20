import { authRedirect, clientIp, handle, jsonWithSession, readJson } from "@/lib/server/http";
import { getMode, signup, ApiError } from "@/lib/server/service";
import { validateAuthInput } from "@/lib/validation";

export async function POST(req: Request) {
  return handle(req, async () => {
    const parsed = validateAuthInput(await readJson(req), true);
    if ("errors" in parsed) throw new ApiError(400, parsed.errors.join(" "));
    const { name, email, password } = parsed.value;
    const result = await signup(name, email, password,
      authRedirect(req, "/login"), clientIp(req));
    return jsonWithSession(
      { profile: result.profile, message: result.message, mode: getMode() },
      result.token, 201, result.refreshToken);
  });
}
