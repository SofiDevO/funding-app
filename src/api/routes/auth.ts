import { Hono } from "hono";
import { deleteCookie } from "hono/cookie";

import type { AuthAccount } from "@/domain/interfaces/auth.repository";
import type { AppEnv } from "@/types/env";
import { D1AuthRepository } from "@/infrastructure/database/auth.repository";
import { Pbkdf2PasswordHasher } from "@/infrastructure/auth/pbkdf2-password-hasher";
import { AUTH_COOKIE, requireAuth } from "../middleware/auth";
import { parseBody } from "../middleware/validate";
import { loginSchema, registerSchema } from "../schemas/auth-schema";
import {  UnauthorizedError } from "../errors/http-error";
import { LoginUser } from "@/application/use-cases/auth/login-user";
import { RegisterDonor } from "@/application/use-cases/auth/register-donor";
import { issueSession } from "@/api/lib/session";

const auth = new Hono<AppEnv>();

function toPublicUser(account: AuthAccount) {
  return {
    id: account.id,
    username: account.username,
    email: account.email,
    role: account.role,
    profilePicture: account.profilePicture,
  };
}

auth.post("/register", async (c)=>{
    const body = await parseBody(c, registerSchema);
    const result = await new RegisterDonor(
        new D1AuthRepository(c.get("db")),
        new Pbkdf2PasswordHasher(),
    ) .execute(body);
    if (result.kind === "taken") throw new UnauthorizedError("Invalid credentials");
    const token = await issueSession(c, result.account);
    return c.json({ token, user: toPublicUser(result.account) });
});

auth.post("/login", async (c) => {
  const body = await parseBody(c, loginSchema);
  const result = await new LoginUser(
    new D1AuthRepository(c.get("db")),
    new Pbkdf2PasswordHasher(),
  ).execute(body);

  if (result.kind === "invalid") {
    throw new UnauthorizedError("Invalid credentials");
  }

  const token = await issueSession(c, result.account);
  return c.json({ token, user: toPublicUser(result.account) });
});

auth.get("/me", requireAuth, (c)=> c.json({user: c.get("user")}));

auth.post("/logout", (c)=>{
    deleteCookie(c, AUTH_COOKIE, {path:"/"});
    return c.body(null, 204);
});

export default auth;
