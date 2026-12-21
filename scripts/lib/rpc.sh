# shellcheck shell=bash
# Sourced by every testnet 46630 script: `. "$ROOT/scripts/lib/rpc.sh"; use_rpc_46630 "$ROOT"`.
# It sets RPC: the private RPC GIFTAVO_RPC_46630 (from the environment, else from ~/giftavo/.env) when it is set and
# answers as chain 46630, otherwise the public RPC (the fallback). It is used for every forge --rpc-url / --fork-url
# and every cast -r. A private URL holds a key: it is never printed. `redact` is a filter for output and logs that
# writes [private RPC] in its place (and [key] for its key), and RPC_NAME says which RPC is in use.
PUBLIC_RPC_46630=https://rpc.testnet.chain.robinhood.com
PRIV_RPC=""
RPC_NAME="public ($PUBLIC_RPC_46630)"

use_rpc_46630() { # use_rpc_46630 <repo root>
  local v=${GIFTAVO_RPC_46630:-}
  if [ -z "$v" ] && [ -f "$1/.env" ]; then
    v=$(sed -n 's/^[[:space:]]*\(export[[:space:]]\{1,\}\)\{0,1\}GIFTAVO_RPC_46630=//p' "$1/.env" | tail -1)
    v=${v%\"}; v=${v#\"}; v=${v%\'}; v=${v#\'}
  fi
  RPC=$PUBLIC_RPC_46630
  case "$v" in
    http://*|https://*)
      PRIV_RPC=$v
      # the private RPC first; if it does not answer as 46630 now, the public one for this run (errors hidden: they
      # would print the URL)
      if [ "$(cast chain-id --rpc-timeout 20 -r "$v" 2>/dev/null)" = "46630" ]; then
        RPC=$v; RPC_NAME="private (GIFTAVO_RPC_46630 in .env)"
      else
        RPC_NAME="public ($PUBLIC_RPC_46630): the private RPC in .env did not answer as 46630"
      fi;;
    "") ;;
    *) RPC_NAME="public ($PUBLIC_RPC_46630): GIFTAVO_RPC_46630 in .env is not an http(s) URL";;
  esac
  echo "RPC for 46630: $RPC_NAME"
}

# redact: copies its input to its output at once (a password prompt shows before its line ends), with the private
# URL and its key replaced. The end of a chunk that could be the start of the URL waits for the next chunk.
redact() {
  if [ -z "$PRIV_RPC" ]; then cat; return; fi
  PRIV="$PRIV_RPC" perl -e '
    $| = 1;
    my $p = $ENV{PRIV}; my @pat = ([$p, "[private RPC]"]);
    my ($path) = $p =~ m{^https?://[^/]+(/[^?#]*)}; my @seg = grep { length } split m{/}, ($path // "");
    push @pat, [$seg[-1], "[key]"] if @seg && length($seg[-1]) >= 16;
    my $buf = "";
    while (sysread(STDIN, my $c, 65536)) {
      $buf .= $c;
      for (@pat) { my ($s, $r) = @$_; $buf =~ s/\Q$s\E/$r/g; }
      my $keep = 0;
      for (@pat) {
        my $s = $_->[0];
        for (my $n = length($s) - 1; $n > $keep; $n--) {
          if (length($buf) >= $n && substr($buf, -$n) eq substr($s, 0, $n)) { $keep = $n; last; }
        }
      }
      print substr($buf, 0, length($buf) - $keep); $buf = substr($buf, length($buf) - $keep);
    }
    print $buf;'
}
