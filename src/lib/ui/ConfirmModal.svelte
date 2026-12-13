<script>
    import { fade, scale } from "svelte/transition";
    import { portal } from "../game/portal.js";

    let {
        open = false,
        title = "Are you sure?",
        message = "",
        cancelLabel = "Cancel",
        confirmLabel = "Confirm",
        confirmVariant = "primary", // 'primary' | 'danger'
        onCancel,
        onConfirm,
    } = $props();
</script>

{#if open}
    <div
        class="modal-backdrop"
        use:portal
        transition:fade={{ duration: 120 }}
    >
        <div
            class="modal"
            transition:scale={{ duration: 150, start: 0.96 }}
        >
            <h3>{title}</h3>
            {#if message}
                <p>{message}</p>
            {/if}
            <div class="modal-actions">
                <button
                    type="button"
                    class="btn secondary"
                    onclick={onCancel}
                >
                    {cancelLabel}
                </button>
                <button
                    type="button"
                    class="btn {confirmVariant === 'danger' ? 'danger' : 'primary'}"
                    onclick={onConfirm}
                >
                    {confirmLabel}
                </button>
            </div>
        </div>
    </div>
{/if}

<style>
    .modal-backdrop {
        position: fixed;
        inset: 0;
        width: 100vw;
        height: 100dvh;
        background: rgba(4, 7, 14, 0.8);
        backdrop-filter: blur(6px);
        -webkit-backdrop-filter: blur(6px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 1rem;
        z-index: 9999;
        overflow-y: auto;
    }

    .modal {
        background: var(--surface-solid);
        border: 1px solid var(--border-top);
        border-radius: var(--radius);
        padding: 1.5rem;
        max-width: 340px;
        width: 100%;
        margin: auto;
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        text-align: center;
        box-shadow: 0 24px 48px rgba(0, 0, 0, 0.6);
    }

    .modal h3 {
        margin: 0;
        font-size: 1.1rem;
    }

    .modal p {
        margin: 0;
        color: var(--muted);
        font-size: 0.9rem;
    }

    .modal-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.75rem;
        margin-top: 0.4rem;
    }
</style>
