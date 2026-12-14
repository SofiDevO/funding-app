import type { AuthAccount, AuthRepository } from "@/domain/interfaces/auth.repository";
import { executeSingle } from "./d1-connection";


export class D1AuthRepository implements AuthRepository{
    private static readonly PROFILE_COLUMNS = {
        username: "username",
        email: "email",
        profilePicture: "profile_picture",
    } as const;

    constructor(private readonly db: D1Database){};

    async findByIdentifier(identifier:string):Promise<AuthAccount | null>{
        const admin = await executeSingle<AuthAccount>(
            this.db,
            `SELECT id, email, username, password_hash AS passwordHash, profile_picture AS profilePicture, 'admin' AS role FROM admin WHERE LOWER(email) = LOWER(?) OR username = ? LIMIT 1`,
            [identifier, identifier]
        );

        if(admin) return admin;
        return executeSingle<AuthAccount>(
            this.db,
            `SELECT id, email, username, password_hash AS passwordHash, profile_picture AS profilePicture, 'donor' AS role FROM users WHERE LOWER(email) = LOWER(?) OR username = ? LIMIT 1`,
            [identifier, identifier]
        );
    };

    async emailOrUsernameTaken(email:string, username:string):Promise<boolean>{
        const row = await executeSingle<{found:number}>(
            this.db,
            `SELECT 1 AS found FROM admin WHERE LOWER(email) = LOWER(?) OR username = ? UNION ALL SELECT 1 AS found FROM users WHERE LOWER(email) = LOWER(?) OR username = ? LIMIT 1`,
            [email, username, email, username],
        );
        return row !== null;
    };

    /** Reads the donor row only; administrator identities use another table. */
    async findById(id: string): Promise<AuthAccount | null> {
        return executeSingle<AuthAccount>(
            this.db,
            `SELECT id, email, username, password_hash AS passwordHash,
                    profile_picture AS profilePicture, 'donor' AS role
             FROM users WHERE id = ? LIMIT 1`,
            [id],
        );
    }

    /** Reads an administrator row without querying the donor table. */
    async findAdminById(id: string): Promise<AuthAccount | null> {
        return executeSingle<AuthAccount>(
            this.db,
            `SELECT id, email, username, password_hash AS passwordHash,
                    profile_picture AS profilePicture, 'admin' AS role
             FROM admin WHERE id = ? LIMIT 1`,
            [id],
        );
    }

    /**
     * Builds the SET clause from a fixed column map, never from request keys.
     * This keeps the dynamic SQL identifiers under application control.
     */
    async updateDonorProfile(
        id: string,
        data: { username?: string; email?: string; profilePicture?: string | null },
    ): Promise<AuthAccount> {
        const assignments: string[] = [];
        const values: (string | null)[] = [];

        for (const [key, column] of Object.entries(D1AuthRepository.PROFILE_COLUMNS)) {
            const value = data[key as keyof typeof data];
            if (value === undefined) continue;
            assignments.push(`${column} = ?`);
            values.push(value);
        }

        if (assignments.length > 0) {
            await this.db
                .prepare(`UPDATE users SET ${assignments.join(", ")} WHERE id = ?`)
                .bind(...values, id)
                .run();
        }

        const account = await this.findById(id);
        if (!account) throw new Error(`Donor ${id} disappeared after profile update`);
        return account;
    }

    /** Checks both account tables while excluding this donor's own row. */
    async identifierTakenByOther(
        email: string,
        username: string,
        excludeId: string,
    ): Promise<boolean> {
        const row = await executeSingle<{ found: number }>(
            this.db,
            `SELECT 1 AS found FROM admin
               WHERE (LOWER(email) = LOWER(?) OR username = ?) AND id <> ?
             UNION ALL
             SELECT 1 AS found FROM users
               WHERE (LOWER(email) = LOWER(?) OR username = ?) AND id <> ?
             LIMIT 1`,
            [email, username, excludeId, email, username, excludeId],
        );
        return row !== null;
    }

    /** Persists a password hash; plaintext credentials never enter this layer. */
    async updateDonorPassword(id: string, passwordHash: string): Promise<void> {
        await this.db
            .prepare("UPDATE users SET password_hash = ? WHERE id = ?")
            .bind(passwordHash, id)
            .run();
    }

    /** Updates admin username/email using its own fixed column whitelist. */
    async updateAdminProfile(
        id: string,
        data: { username?: string; email?: string; profilePicture?: string | null },
    ): Promise<AuthAccount> {
        const assignments: string[] = [];
        const values: (string | null)[] = [];

        for (const [key, column] of Object.entries(D1AuthRepository.PROFILE_COLUMNS)) {
            const value = data[key as keyof typeof data];
            if (value === undefined) continue;
            assignments.push(`${column} = ?`);
            values.push(value);
        }

        if (assignments.length > 0) {
            await this.db
                .prepare(`UPDATE admin SET ${assignments.join(", ")} WHERE id = ?`)
                .bind(...values, id)
                .run();
        }

        const account = await this.findAdminById(id);
        if (!account) throw new Error(`Administrator ${id} disappeared after profile update`);
        return account;
    }

    /** Persists only an administrator's precomputed password hash. */
    async updateAdminPassword(id: string, passwordHash: string): Promise<void> {
        await this.db
            .prepare("UPDATE admin SET password_hash = ? WHERE id = ?")
            .bind(passwordHash, id)
            .run();
    }

    async createDonor(data:{
        email:string,
        username:string,
        passwordHash:string,
        profilePicture?: string | null,
    }): Promise<AuthAccount>{
        const id  = crypto.randomUUID();
        const profilePicture = data.profilePicture ?? null;
        await this.db.prepare(
            "INSERT INTO users(id, email,username, password_hash, profile_picture) VALUES(?,?,?,?,?)"
        ).bind(id, data.email, data.username, data.passwordHash, profilePicture).run();
        return {
            id,
            email:data.email,
            username:data.username,
            passwordHash:data.passwordHash,
            role: "donor",
            profilePicture
        }
    }
}
