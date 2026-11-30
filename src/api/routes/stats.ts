import { Hono } from "hono";
import type { AppEnv } from "@/types/env";
import { GetTopContributor } from "@/application/use-cases/stats/get-top-contributor";
import { D1StatsRepository } from "@/infrastructure/database/stats.repository";


const stats = new Hono<AppEnv>();


stats.get("/top-contributor", async (c)=>{
    const useCase = new GetTopContributor(new D1StatsRepository(c.get("db")));
    const contributor = await useCase.execute();

    c.header("Cache-Control", "public, max-age=60");
    return c.json({ contributor })
});

export default stats;
