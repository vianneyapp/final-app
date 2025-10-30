import express from "express";
const app = express();

app.get("/", (_req, res) => {
  res.send("✅ final-app is running and listening on $PORT");
});

const port = process.env.PORT || 8080;
app.listen(port, () => console.log(`Listening on ${port}`));
