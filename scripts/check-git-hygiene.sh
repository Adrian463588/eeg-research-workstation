#!/bin/sh
set -eu

protected_paths='^(data|datasets/local|database|models|logs|reports|target|A1|POST KONTROL|POST EKSPERIMEN_RUANG [^/]*|TM EEG[^/]*|GelombangAI_Sprint[0-9]*|batch-[^/]*)(/|$)|(^|/)(research-output-[^/]*|external-predictions-[^/]*|unlabeled-[^/]*|reference|node_modules|\.venv)(/|$)|\.(edf\+?|bdf|dhf|gtr|ifo|cnt|xdf|nwb|fif|vhdr|eeg|vmrk|set|fdt|parquet|npy|npz|sqlite3?|db|pt|pth|onnx(\.data)?|pkl|joblib|safetensors|pem|key|pfx|p12|crt|exe|msi|rar|zip|7z|tar(\.gz)?|tgz|xlsx?)$|\.tsbuildinfo$'
env_paths='(^|/)\.env(\.[^/]+)?$'
timeline_paths='^EEG-[0-9]{8}T[0-9]{6}Z-[^/]+/|(^|/)Time Frame - TM - [^/]+\.xlsx?$'
credential_patterns='(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|(AKIA|ASIA)[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|(^|[^A-Za-z0-9])sk-[A-Za-z0-9_-]{20,}|glpat-[0-9A-Za-z_-]{20,}|xox[baprs]-[0-9A-Za-z-]{16,}|-----BEGIN ((RSA|EC|OPENSSH|PGP|ENCRYPTED) )?PRIVATE KEY([ ]BLOCK)?-----)'

fail() {
    printf 'ERROR [DevSecOps] %s\n' "$1" >&2
    exit 1
}

scan_tree() {
    if git ls-tree -rz --name-only --full-tree "$1" | grep -Eizq -e "$protected_paths" -e "$timeline_paths"; then
        fail 'Git contains a prohibited research, build, archive, or key artifact.'
    fi
    if git ls-tree -rz --name-only --full-tree "$1" |
        grep -Eiz "$env_paths" | grep -Eizqv '(^|/)\.env\.example$'; then
        fail 'Git contains a prohibited environment file.'
    fi
    # Quiet matching also checks binary blobs. Never print a credential or its containing line.
    if git grep -a -q -E -e "$credential_patterns" "$1" --; then
        fail 'Git contains a potential credential. Matched content is redacted.'
    else
        result=$?
        [ "$result" -eq 1 ] || fail 'Credential scan did not complete.'
    fi
}

case "${1:-}" in
    --staged)
        scan_tree "$(git write-tree)"
        ;;
    --history)
        revisions=$(git rev-list HEAD)
        for revision in $revisions; do
            scan_tree "$revision"
        done
        ;;
    --all-refs)
        revisions=$(git rev-list HEAD --branches --tags --remotes=origin)
        for revision in $revisions; do
            scan_tree "$revision"
        done
        ;;
    *)
        fail 'Use --staged to scan the index, --history to scan commits reachable from HEAD, or --all-refs to scan all branches, tags, and origin refs.'
        ;;
esac

printf 'PASS [DevSecOps] Git artifact and credential checks.\n'
