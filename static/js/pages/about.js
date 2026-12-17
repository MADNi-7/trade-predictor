// What Bhaav is and how it works, in plain words.
import { make, section } from "../dom.js";
import { percent } from "../format.js";
import { store } from "../store.js";

const paragraphs = texts => texts.map(text => make("p", text));

export default function about() {
  const { cost } = store.setup;
  return ["How it works",
    make("div.prose", make("h1", "How Bhaav works"),
      make("p", make("b", "Bhaav (भाव) means price. "), "It shows the price of gold and of every listed company in the world worth more than ₹1 crore. For gold and 80 large Indian companies it also explains what moved them, and gives the honest chance of a profit or a loss. It is an MCA final year project."),
      section("Where prices come from", ...paragraphs([
        "Prices come from Yahoo Finance. While a page is open, new prices come straight to your browser and move by themselves. If that stream is not available, you see prices that are fetched about every 30 minutes while the market is open, and every 12 hours otherwise. The line at the bottom of each page shows when. Yahoo is an unofficial source, so a price can be late or wrong.",
        "The 80 companies are today’s NIFTY 50 and 30 that used to be in it. Keeping the ones that dropped out makes the test results fairer.",
        "The worldwide list has every company on Yahoo’s list that is worth more than ₹1 crore. Many companies are listed in several countries, so Bhaav keeps each one once, where it mainly trades. It has no forecasts, because the model was never tested outside India.",
        "The quant scores rank the 1,000 busiest shares on NSE against each other after every market day. The system was tested on every share that traded there since 2005, also those that failed later. It looks for what usually does better, and cannot know what one share will do."])),
      section("How the chances are made", ...paragraphs([
        "The model looks at 30 facts about a share after each market day: how it moved, how much it swings, how busy trading was, and what the whole market did. It compares them with about 3 lakh past days and gives a chance.",
        "The price range is simply counted. Bhaav looks at how far past trades ended from where they began, measured in the share’s own usual daily move. The range for 95 of 100 is the one that held 95 of 100 past trades. Being more sure always means a wider range.",
        `A trade means buying at the next opening price and selling after 1 week, 2 weeks or 1 month. Costs of ${percent(cost, 2)} are taken off for taxes, charges and not getting the exact price. Income tax is not included.`,
        "Boosted trees and deep learning were tried too. They did no better, so Bhaav uses the simple model, which is easier to check."])),
      section("How the gold price is worked out", ...paragraphs([
        "India imports nearly all its gold. So the price here is the world price in dollars, times the rupee rate, plus import duty. Knowing the three parts is what lets Bhaav say why gold moved. Between updates the price follows PAX Gold, a token backed by real gold that trades all day."])),
      section("What it cannot do", ...paragraphs([
        "It does not read the news and does not know about company results, elections or wars before they happen. It does not know about market holidays.",
        "It is for learning. It is not advice and not a list of things to buy. In India, only people registered with SEBI may give buy or sell advice to the public."])),
      section("Your data", ...paragraphs(["Your starred shares and practice trades are kept only in your own browser. Bhaav has no accounts and collects nothing about you. Your browser does connect to Yahoo Finance for live prices and to Google Fonts for the letters on the page."])))];
}
