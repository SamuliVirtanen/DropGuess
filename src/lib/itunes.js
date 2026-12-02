export async function searchSongs(query, limit = 6) {
    const clean = query.trim();
    if (clean.length < 2) return [];

    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(clean)}&entity=song&limit=${limit}&country=FI`;
    const res = await fetch(url);

    if (!res.ok) throw new Error('iTunes search failed');
    const data = await res.json();

    return data.results
        .filter((item) => item.previewUrl)
        .map((item) => {
            const rawArt = item.artworkUrl100 || item.artworkUrl60 || '';
            return {
                trackId: String(item.trackId),
                title: item.trackName,
                artist: item.artistName,
                albumArt: rawArt.replace(/\/\d+x\d+/, '/400x400'),
                albumArtFallback: rawArt,
                previewUrl: item.previewUrl
            };
        });
}