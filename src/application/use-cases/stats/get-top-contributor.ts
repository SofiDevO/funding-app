import type { TopContributor } from "@/domain/entities/top-contributor";
import type { StatsRepository } from "@/domain/interfaces/stats.repository";


export class GetTopContributor {
    constructor(private readonly statsRepo:StatsRepository){};

    async execute(): Promise<TopContributor | null>{
        return this.statsRepo.findTopContributor()
    }
};
