export function portal(node) {
    if (typeof document !== "undefined") {
        document.body.appendChild(node);
    }
    return {
        destroy() {
            if (node.parentNode) {
                node.parentNode.removeChild(node);
            }
        },
    };
}
