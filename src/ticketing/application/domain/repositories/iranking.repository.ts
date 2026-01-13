export interface IRankingRepository {
	updateSalesInfo(
		concertId: number,
		totalSeats: number,
		confirmedCount: number,
	): Promise<void>;
	getRanking(limit: number): Promise<{ concertId: string; score: number }[]>;
}
