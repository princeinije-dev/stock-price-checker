'use strict';

const axios = require('axios');
const mongoose = require('mongoose');
const crypto = require('crypto');

// Store stock symbols and anonymized IP hashes.
const stockSchema = new mongoose.Schema({
  stock: { type: String, unique: true, required: true },
  likedBy: { type: [String], default: [] }
});

const Stock = mongoose.models.Stock ||
  mongoose.model('Stock', stockSchema);

module.exports = function (app) {

  app.route('/api/stock-prices')
    .get(async function (req, res) {
      try {
        let stocks = req.query.stock;

        if (!stocks) {
          return res.status(400).json({ error: 'Stock is required' });
        }

        // Accept one stock or two stocks.
        if (!Array.isArray(stocks)) stocks = [stocks];

        if (stocks.length > 2) {
          return res.status(400).json({ error: 'Maximum two stocks allowed' });
        }

        stocks = stocks.map(s => s.toUpperCase());

        // Hash the IP address before storing it.
        const ip = req.ip;
        const ipHash = crypto
          .createHash('sha256')
          .update(ip + (process.env.IP_HASH_SECRET || 'stockchecker-salt'))
          .digest('hex');

        const results = await Promise.all(stocks.map(async symbol => {

          // Get the stock price.
          const response = await axios.get(
            `https://stock-price-checker-proxy.freecodecamp.rocks/v1/stock/${encodeURIComponent(symbol)}/quote`
          );

          // Add a like only if this IP hasn't liked this stock before.
          const update = {
            $setOnInsert: { stock: symbol }
          };

          if (req.query.like === 'true') {
            update.$addToSet = { likedBy: ipHash };
          }

          const stockRecord = await Stock.findOneAndUpdate(
            { stock: symbol },
            update,
            { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
          );

          return {
            stock: response.data.symbol,
            price: response.data.latestPrice,
            likes: stockRecord.likedBy.length
          };
        }));

        // Return one stock.
        if (results.length === 1) {
          return res.json({ stockData: results[0] });
        }

        // Return two stocks with relative likes.
        const difference = results[0].likes - results[1].likes;

        res.json({
          stockData: [
            { stock: results[0].stock, price: results[0].price, rel_likes: difference },
            { stock: results[1].stock, price: results[1].price, rel_likes: -difference }
          ]
        });

      } catch (err) {
        console.error(err.message);
        res.status(500).json({ error: 'Unable to fetch stock data' });
      }
    });

};
