#!/bin/sh
# Fake `claude` for the demo GIF: returns anonymized auth status per profile.
# Selected via CCX_CLAUDE_BIN by build-demo.sh — never used at runtime.
case "$CLAUDE_CONFIG_DIR" in
  */personal)   email="me@example.com"; plan="max" ;;
  */work)       email="dev@acme.dev";  plan="team" ;;
  */automation) email="bot@acme.dev";  plan="pro" ;;
  *)            printf '{"loggedIn":false,"authMethod":"none"}\n'; exit 0 ;;
esac

if [ "$1" = "auth" ] && [ "$2" = "status" ]; then
  printf '{"loggedIn":true,"authMethod":"claude.ai","apiProvider":"firstParty","email":"%s","orgName":"Acme","subscriptionType":"%s"}\n' "$email" "$plan"
fi
exit 0
