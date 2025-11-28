// server.js
require("dotenv").config();

const express = require("express");
const axios = require("axios");
const cors = require("cors");
const path = require("path");

const app = express();

// ===== Middlewares =====
app.use(cors());
app.use(express.json());

// 如果你之後想把 index.html 放在 public/ 底下，可以打開這行
// app.use(express.static(path.join(__dirname, "public")));

// ===== 環境變數 =====
const PORT = process.env.PORT || 3000;
const CWA_API_KEY = process.env.CWA_API_KEY;

if (!CWA_API_KEY) {
  console.warn(
    "[警告] 尚未設定 CWA_API_KEY，請在專案根目錄建立 .env 並加入：CWA_API_KEY=你的金鑰"
  );
}

// ===== CWA API 設定 =====
const CWA_BASE_URL =
  "https://opendata.cwa.gov.tw/api/v1/rest/datastore/F-C0032-001";

/**
 * 從 CWA 取得指定縣市的 36 小時預報並整理成前端好讀格式
 * @param {string} cityName - 例如：'高雄市', '花蓮縣'
 * @returns {Promise<{ city: string, updateTime: string, forecasts: Array }>}
 */
async function fetchCityWeather(cityName) {
  if (!CWA_API_KEY) {
    const err = new Error("尚未設定 CWA_API_KEY");
    err.statusCode = 500;
    throw err;
  }

  try {
    const params = {
      Authorization: CWA_API_KEY,
      format: "JSON",
      locationName: cityName,
    };

    const response = await axios.get(CWA_BASE_URL, { params });

    const { data } = response;

    if (!data || !data.records || !Array.isArray(data.records.location)) {
      const err = new Error("CWA 回傳格式異常");
      err.statusCode = 500;
      throw err;
    }

    const location = data.records.location[0];
    if (!location) {
      const err = new Error(`找不到「${cityName}」的天氣資料`);
      err.statusCode = 404;
      throw err;
    }

    const { locationName, weatherElement } = location;

    // 轉成 { Wx: [...], PoP: [...], MinT: [...], MaxT: [...], CI: [...], WS: [...] }
    const elementMap = {};
    weatherElement.forEach((el) => {
      elementMap[el.elementName] = el.time || [];
    });

    const Wx = elementMap["Wx"] || [];
    const PoP = elementMap["PoP"] || [];
    const MinT = elementMap["MinT"] || [];
    const MaxT = elementMap["MaxT"] || [];
    const CI = elementMap["CI"] || [];
    const WS = elementMap["WS"] || [];

    // 更新時間：取第一筆 Wx 的 startTime 當代表
    const updateTime =
      (Wx[0] && Wx[0].startTime) || data.records.datasetDescription || "";

    // 整理成前端用的 forecasts 陣列
    const forecasts = Wx.map((wxItem, idx) => {
      const popItem = PoP[idx] || {};
      const minItem = MinT[idx] || {};
      const maxItem = MaxT[idx] || {};
      const ciItem = CI[idx] || {};
      const wsItem = WS[idx] || {};

      return {
        startTime: wxItem.startTime || "",
        endTime: wxItem.endTime || "",
        weather:
          (wxItem.parameter && wxItem.parameter.parameterName) || "—",
        rain:
          (popItem.parameter && popItem.parameter.parameterName + "%") ||
          "—",
        minTemp:
          (minItem.parameter && minItem.parameter.parameterName + "°C") ||
          "—",
        maxTemp:
          (maxItem.parameter && maxItem.parameter.parameterName + "°C") ||
          "—",
        comfort:
          (ciItem.parameter && ciItem.parameter.parameterName) || "—",
        windSpeed:
          (wsItem.parameter && wsItem.parameter.parameterName) || "—",
      };
    });

    return {
      city: locationName || cityName,
      updateTime,
      forecasts,
    };
  } catch (error) {
    // axios 的錯誤處理
    if (error.response) {
      console.error(
        "[CWA Error]",
        error.response.status,
        error.response.data
      );
      const err = new Error(
        `CWA API 回傳錯誤（HTTP ${error.response.status}）`
      );
      err.statusCode = 500;
      throw err;
    } else if (error.request) {
      console.error("[CWA Error] 無回應", error.message);
      const err = new Error("無法連線到 CWA API");
      err.statusCode = 502;
      throw err;
    } else if (error.statusCode) {
      // 自己上面丟出來的錯誤（帶 statusCode）
      throw error;
    } else {
      console.error("[CWA Error] 未知錯誤", error.message);
      const err = new Error("取得 CWA 資料時發生未知錯誤");
      err.statusCode = 500;
      throw err;
    }
  }
}

// ===== Routes =====

// 首頁
app.get("/", (req, res) => {
  res.json({
    message: "歡迎使用 CWA 天氣預報 API",
    endpoints: {
      weather: "/api/weather?city=城市名稱（例如：高雄市、花蓮縣）",
      kaohsiung: "/api/weather/kaohsiung（相容舊版路由）",
      health: "/api/health",
    },
  });
});

// 健康檢查
app.get("/api/health", (req, res) => {
  res.json({
    status: "OK",
    timestamp: new Date().toISOString(),
    env: process.env.NODE_ENV || "development",
  });
});

// ✅ 新：多縣市共用版本
// GET /api/weather?city=花蓮縣
app.get("/api/weather", async (req, res) => {
  const city = req.query.city || "高雄市"; // 如果沒帶，預設高雄市

  try {
    const result = await fetchCityWeather(city);
    res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error("[/api/weather] Error:", error.message);
    res.status(error.statusCode || 500).json({
      success: false,
      error: "WeatherFetchError",
      message: error.message || "取得天氣資料失敗",
    });
  }
});

// ✅ 舊版：只抓高雄的路由（保留相容）
app.get("/api/weather/kaohsiung", async (req, res) => {
  const city = "高雄市";

  try {
    const result = await fetchCityWeather(city);
    res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error("[/api/weather/kaohsiung] Error:", error.message);
    res.status(error.statusCode || 500).json({
      success: false,
      error: "WeatherFetchError",
      message: error.message || "取得高雄天氣資料失敗",
    });
  }
});

// ===== 啟動伺服器 =====
app.listen(PORT, () => {
  console.log(`CWA Weather API server is running on http://localhost:${PORT}`);
});
