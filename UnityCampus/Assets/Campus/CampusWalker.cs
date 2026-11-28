using UnityEngine;
using UnityEngine.InputSystem;

[RequireComponent(typeof(CharacterController))]
public sealed class CampusWalker : MonoBehaviour
{
    [SerializeField] private Transform view;
    [SerializeField] private float walkSpeed = 4.7f;
    [SerializeField] private float runSpeed = 9.2f;
    [SerializeField] private float sensitivity = 0.11f;

    private CharacterController controller;
    private bool flying;
    private float pitch;
    private float verticalSpeed;
    private Vector3 gatePosition;
    private Quaternion gateRotation;
#if UNITY_WEBGL && !UNITY_EDITOR
    private float nextPositionReport;
    [System.Runtime.InteropServices.DllImport("__Internal")]
    private static extern void CampusReportPosition(float x, float z, float yaw, float height, int flying);
#endif

    public void SetView(Transform cameraView) => view = cameraView;

    private void Awake()
    {
        controller = GetComponent<CharacterController>();
        gatePosition = transform.position;
        gateRotation = transform.rotation;
        if (FindAnyObjectByType<CampusVegetation>() != null)
            gameObject.AddComponent<CampusClimate>();
#if UNITY_WEBGL && !UNITY_EDITOR
        WebGLInput.captureAllKeyboardInput = false;
#endif
    }

    public void ReleasePointer() => Unlock();

    [UnityEngine.Scripting.Preserve]
    public void ToggleFlight()
    {
        flying = !flying;
        verticalSpeed = 0f;
    }

    public void ReturnToGate()
    {
        flying = false;
        controller.enabled = false;
        transform.SetPositionAndRotation(gatePosition, gateRotation);
        controller.enabled = true;
        verticalSpeed = 0f;
        pitch = 0f;
        view.localRotation = Quaternion.identity;
    }

    private void Update()
    {
        Vector3 position = transform.position;
        if (position.y < -12f || Mathf.Abs(position.x) > 885f || position.z < -682f || position.z > 708f)
        {
            ReturnToGate();
            position = transform.position;
        }
#if UNITY_WEBGL && !UNITY_EDITOR
        if (Time.unscaledTime >= nextPositionReport)
        {
            nextPositionReport = Time.unscaledTime + .18f;
            CampusReportPosition(position.x, position.z, transform.eulerAngles.y, position.y, flying ? 1 : 0);
        }
#endif
        Keyboard keyboard = Keyboard.current;
        Mouse mouse = Mouse.current;
        if (keyboard == null || mouse == null || view == null)
            return;

        if (keyboard.escapeKey.wasPressedThisFrame)
        {
            Unlock();
            return;
        }
        if (Cursor.lockState != CursorLockMode.Locked)
        {
            if (mouse.leftButton.wasPressedThisFrame && Application.isFocused)
            {
                Cursor.lockState = CursorLockMode.Locked;
                Cursor.visible = false;
            }
            return;
        }

#if !UNITY_WEBGL || UNITY_EDITOR
        if (keyboard.fKey.wasPressedThisFrame)
            ToggleFlight();
#endif

        Vector2 delta = mouse.delta.ReadValue() * sensitivity;
        transform.Rotate(0f, delta.x, 0f);
        pitch = Mathf.Clamp(pitch - delta.y, -86f, 86f);
        view.localRotation = Quaternion.Euler(pitch, 0f, 0f);

        float horizontal = Axis(keyboard.dKey.isPressed || keyboard.rightArrowKey.isPressed,
                                keyboard.aKey.isPressed || keyboard.leftArrowKey.isPressed);
        float forward = Axis(keyboard.wKey.isPressed || keyboard.upArrowKey.isPressed,
                             keyboard.sKey.isPressed || keyboard.downArrowKey.isPressed);
        Vector3 direction = Vector3.ClampMagnitude(transform.right * horizontal + transform.forward * forward, 1f);
        bool sprint = keyboard.leftShiftKey.isPressed || keyboard.rightShiftKey.isPressed;
        if (flying)
        {
            float climb = Axis(keyboard.spaceKey.isPressed, keyboard.cKey.isPressed);
            Vector3 flightDirection = Vector3.ClampMagnitude(direction + Vector3.up * climb, 1f);
            Vector3 target = position + flightDirection * (sprint ? 35f : 16f) * Time.deltaTime;
            target.x = Mathf.Clamp(target.x, -885f, 885f);
            target.y = Mathf.Clamp(target.y, -10f, 160f);
            target.z = Mathf.Clamp(target.z, -682f, 708f);
            controller.Move(target - position);
            return;
        }

        Vector3 velocity = direction * (sprint ? runSpeed : walkSpeed);

        if (controller.isGrounded && verticalSpeed < 0f)
            verticalSpeed = -2f;
        if (controller.isGrounded && keyboard.spaceKey.wasPressedThisFrame)
            verticalSpeed = 4.5f;
        verticalSpeed = Mathf.Max(-35f, verticalSpeed - 15f * Time.deltaTime);
        CollisionFlags collisions = controller.Move((velocity + Vector3.up * verticalSpeed) * Time.deltaTime);
        if ((collisions & CollisionFlags.Above) != 0 && verticalSpeed > 0f)
            verticalSpeed = 0f;
    }

    private static float Axis(bool positive, bool negative) =>
        (positive ? 1f : 0f) - (negative ? 1f : 0f);

    private void OnApplicationFocus(bool focused)
    {
        if (!focused)
            Unlock();
    }

    private void OnDisable() => Unlock();

    private static void Unlock()
    {
        Cursor.lockState = CursorLockMode.None;
        Cursor.visible = true;
    }
}
