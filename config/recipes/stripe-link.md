---
id: stripe-link
name: Take money with a Stripe payment link
does: a pay button on a page, without a server
words: stripe, payment, payments, pay, checkout, donate, donation, tip, paypal, buy
needs:
files:
beside: page
---
Simplest and safest: a payment link. Stripe shows the pay page; the site only has a normal link. No server, no key, no card field of your own.
Put the address in one place, for example in the script:
const PAY = "https://buy.stripe.com/test_REPLACE";
Button: <a href="..." rel="noopener">Buy for 5 €</a>. While it still says REPLACE, show "Not for sale yet" in place of the button, so nothing pretends to work.
Never ask in the chat for a key that starts with sk_ or rk_, never write one into code, and never build a form for card numbers. Never invent prices, reviews or a company.
check file index.html
Check by reading: the address starts with https://buy.stripe.com/ and stands in one place only. A link with test_ in it takes no real money; say which kind is in the page.
For several goods: one link each. For something that must be unlocked after paying, a server is needed: say so, do not fake it. Only a server uses a key: ask_for_key with name STRIPE_SECRET_KEY, first one with sk_test_.
if "test_": real cards are refused by a test link. That is right.
person: Make the link at https://dashboard.stripe.com/payment-links, first in a sandbox, then for real; copy its address here. Selling needs their own Stripe account, with Stripe's rules on age and identity, and there may be tax and refund duties. If they are under 18, a parent should do this with them. Straycode never handles the money.
