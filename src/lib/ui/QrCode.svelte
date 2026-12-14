<script>
    import { t } from "../i18n/i18n.svelte.js";
    import QRCode from "qrcode";
    import { Copy, Check } from "lucide-svelte";
    import { hapticConfirm } from "../services/haptics.js";

    let { roomCode, size = 148 } = $props();

    let qrDataUrl = $state("");
    let copied = $state(false);

    let joinUrl = $derived.by(() => {
        if (typeof window === "undefined" || !roomCode) return "";
        const url = new URL(window.location.origin + window.location.pathname);
        url.searchParams.set("room", roomCode.toUpperCase());
        return url.toString();
    });

    $effect(() => {
        if (!joinUrl) {
            qrDataUrl = "";
            return;
        }
        QRCode.toDataURL(joinUrl, {
            width: size * 2,
            margin: 1,
            color: {
                dark: "#070b14",
                light: "#f8fafc",
            },
        })
            .then((url) => {
                qrDataUrl = url;
            })
            .catch(() => {
                qrDataUrl = "";
            });
    });

    async function copyJoinLink() {
        if (!joinUrl) return;
        try {
            await navigator.clipboard.writeText(joinUrl);
            hapticConfirm();
            copied = true;
            setTimeout(() => {
                copied = false;
            }, 1800);
        } catch {
            // Ignore clipboard errors on restricted contexts
        }
    }
</script>

{#if qrDataUrl}
    <div class="qr-card">
        <img
            src={qrDataUrl}
            alt={`Join room ${roomCode}`}
            width={size}
            height={size}
        />
        <button type="button" class="copy-btn" onclick={copyJoinLink}>
            {#if copied}
                <Check size={14} />
                <span>{t("lobby.copied")}</span>
            {:else}
                <Copy size={14} />
                <span>{t("lobby.copyLink")}</span>
            {/if}
        </button>
    </div>
{/if}

<style>
    .qr-card {
        display: inline-flex;
        flex-direction: column;
        align-items: center;
        gap: 0.45rem;
        padding: 0.65rem;
        border-radius: 14px;
        background: rgba(7, 11, 20, 0.75);
        border: 1px solid var(--border);
    }

    .qr-card img {
        display: block;
        border-radius: 8px;
        background: #f8fafc;
    }

    .copy-btn {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0.3rem 0.65rem;
        border-radius: 999px;
        border: 1px solid var(--border);
        background: var(--surface-2);
        color: var(--muted);
        font-size: 0.75rem;
        font-weight: 600;
        cursor: pointer;
    }

    .copy-btn:hover {
        color: var(--text);
        border-color: rgba(56, 189, 248, 0.4);
    }
</style>
