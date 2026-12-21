// Trusted Hoprift UI only. Never hand a platform bearer token to user games.
export type GameId = 'apex' | 'riptide' | 'castaway' | 'toypanic'
export type Stats = { played: number; wins: number; best: number | null }
export type Progress = {
    settings?: Record<string, string | boolean | number>
    state: Record<string, unknown>
    revision: number
    inventory: string[]
    achievements: string[]
    stats: Stats
}

export function hopriftGame(
    game: GameId,
    request: <T>(path: string, method?: string, data?: unknown) => Promise<T>
) {
    const path = '/api/games/' + game
    return {
        load: () => request<Progress>(path),
        save: (state: Progress['state'], revision: number) =>
            request<{ revision: number }>(path, 'PUT', { state, revision }),
        leaderboard: () => request<{ name: string; score: number }[]>(path + '/leaderboard'),
        launch: () => request<{ url: string; ticket: string }>(path + '/launch', 'POST'),
    }
}
