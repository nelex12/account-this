using AccountThis.Api.Models;
using AccountThis.Api.Security;
using AccountThis.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace AccountThis.Api.Controllers;

[ApiController]
[Route("api/tools")]
[Authorize(Roles = "Issuer,Owner")]
public class ToolsController(IToolsService toolsService, ToolPhotoProcessor photoProcessor) : ControllerBase
{
    /// <summary>Активные инструменты компании.</summary>
    [HttpGet]
    public async Task<ActionResult<List<Tool>>> GetTools(CancellationToken cancellationToken)
    {
        return await toolsService.GetActiveToolsAsync(User.GetCompanyId(), cancellationToken);
    }

    /// <summary>Добавление инструмента.</summary>
    [HttpPost]
    [ProducesResponseType(StatusCodes.Status201Created)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<Tool>> CreateTool([FromBody] CreateToolRequest request, CancellationToken cancellationToken)
    {
        var tool = await toolsService.CreateAsync(User.GetCompanyId(), User.GetUserId(), request, cancellationToken);
        return CreatedAtAction(nameof(GetTool), new { id = tool.Id }, tool);
    }

    /// <summary>Карточка инструмента.</summary>
    [HttpGet("{id}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<Tool>> GetTool(Guid id, CancellationToken cancellationToken)
    {
        var tool = await toolsService.GetByIdAsync(User.GetCompanyId(), id, cancellationToken);
        return tool is null ? ToolNotFound(id) : tool;
    }

    [HttpGet("{id}/photo")]
    [Produces("image/webp", "application/problem+json")]
    [ProducesResponseType(typeof(FileContentResult), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetPhoto(Guid id, CancellationToken cancellationToken)
    {
        var webp = await toolsService.GetPhotoAsync(User.GetCompanyId(), id, cancellationToken);
        if (webp is null)
            return Problem(statusCode: StatusCodes.Status404NotFound, detail: "Фото инструмента не найдено.");

        Response.Headers.CacheControl = "private, no-store";
        Response.Headers.XContentTypeOptions = "nosniff";
        return File(webp, "image/webp");
    }

    [HttpPut("{id}/photo")]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(ToolPhotoProcessor.MaxRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = ToolPhotoProcessor.MaxRequestBytes)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status413PayloadTooLarge)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status415UnsupportedMediaType)]
    public async Task<IActionResult> PutPhoto(Guid id, [FromForm] ToolPhotoUpload upload, CancellationToken cancellationToken)
    {
        byte[] webp;
        try
        {
            webp = await photoProcessor.ProcessAsync(upload.Photo, cancellationToken);
        }
        catch (ToolPhotoException error)
        {
            return Problem(statusCode: error.StatusCode, detail: error.Message);
        }

        return await toolsService.SavePhotoAsync(User.GetCompanyId(), id, webp, cancellationToken) ? NoContent() : ToolNotFound(id);
    }

    [HttpDelete("{id}/photo")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeletePhoto(Guid id, CancellationToken cancellationToken)
    {
        return await toolsService.DeletePhotoAsync(User.GetCompanyId(), id, cancellationToken) ? NoContent() : ToolNotFound(id);
    }

    /// <summary>Изменение состояния инструмента.</summary>
    [HttpPatch("{id}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UpdateToolCondition(Guid id, [FromBody] UpdateToolConditionRequest request, CancellationToken cancellationToken)
    {
        return await toolsService.UpdateConditionAsync(User.GetCompanyId(), User.GetUserId(), id, request, cancellationToken) ? Ok() : ToolNotFound(id);
    }

    /// <summary>Списание инструмента.</summary>
    [HttpDelete("{id}")]
    [Authorize(Roles = "Owner")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ValidationProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteTool(Guid id, CancellationToken cancellationToken)
    {
        return await toolsService.DeactivateAsync(User.GetCompanyId(), User.GetUserId(), id, cancellationToken) ? Ok() : ToolNotFound(id);
    }

    private ObjectResult ToolNotFound(Guid id) =>
        Problem(statusCode: StatusCodes.Status404NotFound, detail: $"Инструмент с id {id} не найден");
}
