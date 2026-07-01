# Custom Rate Limiter Worker API Documentation
**By New Light Devlopment**

This API documentation covers the deployment and structural contract of the Cloudflare Worker Rate Limiter utility. The service supports evaluating incoming requests via **GET (Query Parameters)** or **POST (JSON Payloads)** using Upstash Redis-backed sliding window algorithms.

---

## Base Configuration Matrix

The rate limiter contains a pre-compiled mapping schema built directly into the core isolation engine. When invoking the system, you can either explicitly write custom thresholds or pass a profile key referencing these preset allocations:

| Profile Key | Rate Windows Included | Common Target Use-Cases |
| --- | --- | --- |
| `"default"` | 5 requests / 1 sec (Burst)<br>

<br>40 requests / 1 min (Sustained) | Standard API endpoints, consumer routing. |
| `"premium"` | 20 requests / 1 sec (Burst)<br>

<br>300 requests / 1 min (Sustained) | Authenticated, high-tier corporate clients. |
| `"webhooks"` | 2 requests / 1 sec (Drop)<br>

<br>1000 requests / 1 hour (Cap) | External platform notifications (e.g., Stripe, GitHub). |
| `"heavyEndpoint"` | 1 request / 5 sec | Expensive compute logic, report downloads, DB exports. |

---

## 1. Evaluate Traffic via GET

Ideal for checking rate limits on incoming queries directly at your proxy/routing layer without allocating processing power to deserialize JSON payload buffers.

### Request Definition

* **HTTP Method:** `GET`
* **Path:** `/`
* **Query Parameters:**
* `id` *(Optional)*: A string mapping explicitly to a key inside the Configuration Matrix (`default`, `premium`, `webhooks`, `heavyEndpoint`). Defaults to `default` if omitted.



### Execution Header Evaluation

When handling an incoming `GET` request, the worker automatically extracts the tracking metrics out of the routing headers:

* **Unique Identification Composite:** Compiled as `${User-Agent}:${CF-Connecting-IP}`

### Example Request

```http
GET https://custom-rate-limiter.new-light.workers.dev/?id=premium HTTP/1.1
Host: custom-rate-limiter.new-light.workers.dev
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)
CF-Connecting-IP: 192.0.2.1

```

---

## 2. Evaluate Traffic via POST

Designed for internal service bindings or complex orchestration pipelines where you want to pass customized array constraints or enforce explicit client definitions from your server layer.

### Request Definition

* **HTTP Method:** `POST`
* **Path:** `/`
* **Headers:** `Content-Type: application/json`

### JSON Body Properties

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `clientIP` | `string` | **Yes** | The destination IP address of the user being throttled. |
| `userAgent` | `string` | **Yes** | The User-Agent string configuration of the consumer. |
| `id` | `string` | **Yes** | A context tracking string representing the specific endpoint module name. |
| `limits` | `string` | `Array` | **Yes** | Pass a profile key string matching the matrix (e.g., `"premium"`) **OR** pass a custom `LimitConfig[]` array structure. |

#### Custom LimitConfig Object Schema

If passing an array explicitly to `limits`, every element within the array must match this structural signature:

```typescript
{
  limit: number;                 // Maximum number of tokens allowed in window
  id?: string;                   // Optional unique string identification suffix
  window: `${number} ${s|m|h}`;  // Window duration template (e.g., "10 s", "5 m", "1 h")
}

```

### Example Request (Using Profile String)

```json
{
  "clientIP": "192.0.2.1",
  "userAgent": "InternalGatewayProxy/1.0",
  "id": "checkout-submission-form",
  "limits": "heavyEndpoint"
}

```

### Example Request (Using Fully Custom Array)

```json
{
  "clientIP": "192.0.2.1",
  "userAgent": "Mozilla/5.0",
  "id": "custom-sandbox-route",
  "limits": [
    { "limit": 3, "window": "10 s", "id": "sandbox-burst" },
    { "limit": 15, "window": "5 m", "id": "sandbox-cap" }
  ]
}

```

---

## API Response Dictionary

Regardless of whether you hit the endpoint using `GET` or `POST`, the system evaluates the state matrices synchronously and returns an identical JSON response envelope:

### Standard Response Structure

```json
{
  "isLimited": false,
  "success": true,
  "error": null
}

```

### Properties Definition

* **`isLimited` (`boolean`):** Evaluates to `true` if **any** of the processed tracking rules have been exhausted. Returns `false` if the consumer is safely under their current threshold capacity bounds.
* **`success` (`boolean`):** Indicates whether the validation engine ran successfully and Upstash Redis was able to increment the token buckets.
* **`error` (`string | null`):** Contains debugging details or stack traces if execution faults out inside the worker kernel layer.

---

## Error Status Codes Reference

| HTTP Code | Condition Scenario | Typical Response Payload |
| --- | --- | --- |
| **`400 Bad Request`** | Missing IP, User-Agent header, context ID, or invalid profile array parameters passed. | `{"success":false,"error":"Bad Request: Missing client tracking identifiers..."}` |
| **`404 Not Found`** | A profile string was requested via query parameter or JSON body that does not exist. | `{"success":false,"error":"Config ID \"invalid-key\" not found."}` |
| **`405 Method Not Allowed`** | The endpoint was hit using an unhandled verb format (e.g., `PUT`, `DELETE`). | `{"error":"Method Not Allowed. Use GET or POST"}` |
| **`500 Internal Error`** | Upstash Redis connection timeout, invalid token configuration credentials, or network drops. | `{"success":false,"error":"Upstash connection closed","isLimited":true}` |

> ⚠️ **Fail-Safe Operational Note:** In the event of an unexpected `500 Internal Error` exception inside the script, the engine returns `"isLimited": true` by default. This configures your application to **fail closed**—protecting your upstream services and database instances from unexpected brute-force floods if your caching tier ever experiences down-time.
